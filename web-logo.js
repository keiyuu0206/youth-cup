// チームロゴのアップロード：背景を透明にし、粗い画像は輪郭をきれいに描き直した案を並べて、選んでから使う。
// 加工はブラウザの中だけで行う（web-logo-engine.js）。画像は外部に送らない。保存は従来どおり data URL。
import { h, mount, modal, resizeImage } from './web-ui.js';
import { blobToCanvas, scaled, resample, mkCanvas, ctx2d, bbox, cutLogo, redrawLogo } from './web-logo-engine.js';

const SIZE = 320; // 保存する大きさ（px）
const MAX_LEN = 90_000; // data URL の長さの目安。管理画面は全チームのロゴをまとめて読むので、大きくしすぎない
const MIN_REDRAW = 400; // 描き直しを出すロゴの大きさ（px）。これより小さいと文字の形が崩れる

// 正方形の中央に置いて data URL にする。大きすぎるときは少しずつ小さくする
function encode(canvas) {
  const box = bbox(canvas);
  if (!box) return null;
  let last = null;
  for (const size of [SIZE, 256, 200, 160]) {
    const k = (size * 0.96) / Math.max(box.w, box.h);
    const w = Math.max(1, Math.round(box.w * k)), hh = Math.max(1, Math.round(box.h * k));
    const crop = mkCanvas(box.w, box.h);
    ctx2d(crop).drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    const out = mkCanvas(size, size);
    ctx2d(out).drawImage(resample(crop, w, hh), Math.round((size - w) / 2), Math.round((size - hh) / 2));
    // WebP に対応していないブラウザ（Safari）では PNG が返る
    const list = [out.toDataURL('image/png'), out.toDataURL('image/webp', 0.92)].sort((a, b) => a.length - b.length);
    last = list[0];
    if (last.length <= MAX_LEN) return last;
  }
  return last;
}

// 加工した案を作る。{ cut, keep, redraw, best, note }（作れなかった案は null）
export async function makeLogoOptions(file) {
  const src = scaled(await blobToCanvas(file, 1600), 640);
  const cut = await cutLogo(src);
  if (!cut) return { cut: null, redraw: null, best: 'orig', note: '背景とロゴの境目を見分けられませんでした。元の画像のまま使うか、別の画像を選んでください。' };
  const cutUrl = encode(cut.canvas);
  await new Promise((r) => setTimeout(r, 0));
  let redraw = null;
  try {
    // 小さすぎる画像は文字の形が崩れるので描き直さない
    const r = redrawLogo(scaled(cut.canvas, 720), SIZE * 2);
    if (r && r.report.ok && cut.srcSize >= MIN_REDRAW) redraw = encode(r.canvas);
  } catch { /* 描き直せないロゴ。背景の透明化だけを案内する */ }
  // くっきりした画像は、元のデザインのまま（透明化だけ）を最初に選ぶ
  const rough = cut.clarity < 0.55;
  return {
    cut: cutUrl, keep: cut.keepAlt ? encode(cut.keepAlt) : null, redraw, best: redraw && rough ? 'redraw' : 'cut',
    note: !cut.sure ? '背景の判定に自信がありません。欠けや消し残しがないか確認してください。'
      : redraw ? '' : cut.srcSize < MIN_REDRAW ? '画像が小さいため、描き直しは出していません（文字が崩れるため）。もっと大きい画像があれば選び直してください。'
        : 'このロゴは模様が細かく、描き直すと形が変わるため、描き直しは出していません。',
  };
}

// ファイルを選んだあとに開く。選んだロゴの data URL を返す（やめたときは null）
export async function pickTeamLogo(file) {
  if (!file) return null;
  if (file.type === 'image/svg+xml') return resizeImage(file); // 図形データはもともときれいなので、そのまま使う
  const orig = await resizeImage(file, SIZE);
  return new Promise((resolve) => {
    let done = false, pick = 'orig', opts = null, bg = '';
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const body = h('div', { class: 'lg-body', 'aria-live': 'polite' });
    const draw = () => {
      if (!opts) return mount(body, h('p', { class: 'lg-wait' }, 'ロゴをきれいにしています…（数秒かかります）'));
      const card = (key, title, note, url) => h('label', { class: `lg-opt${pick === key ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'lg-pick', value: key, checked: pick === key, onchange: () => { pick = key; draw(); body.querySelector(`input[value="${key}"]`).focus(); } }),
        h('span', { class: `lg-img ${bg}` }, h('img', { src: url, alt: title })),
        h('strong', null, title), h('small', { class: 'muted' }, note));
      mount(body,
        h('div', { class: 'lg-list' },
          opts.redraw ? card('redraw', 'きれいに描き直す', '輪郭と文字をくっきり', opts.redraw) : null,
          opts.cut ? card('cut', '背景だけ透明', '元のデザインのまま', opts.cut) : null,
          opts.keep ? card('keep', '白いふちも残す', '背景とつながる内側の白を消さない', opts.keep) : null,
          card('orig', '元の画像のまま', '加工しない', orig)),
        opts.note ? h('p', { class: 'lg-note' }, opts.note) : null,
        h('div', { class: 'lg-foot' },
          h('p', { class: 'muted small' }, '文字のつづりや細かい所が元と同じか、確認してから使ってください。'),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { bg = bg ? '' : 'color'; draw(); } }, bg ? '白い背景で見る' : '色の背景で見る')));
    };
    draw();
    const m = modal({
      title: 'ロゴの確認', content: body, onClose: () => finish(null),
      actions: [{ label: 'やめる', kind: 'btn-ghost' }, { label: 'このロゴを使う', kind: 'btn-primary', onClick: () => { if (!opts) return true; finish(pick === 'orig' ? orig : opts[pick]); } }],
    });
    const ok = m.box.querySelector('.actions .btn-primary');
    ok.disabled = true;
    // 画面の表示を先に済ませてから重い処理を始める
    setTimeout(async () => {
      try { opts = await makeLogoOptions(file); } catch { opts = { cut: null, redraw: null, best: 'orig', note: 'この画像は加工できませんでした。元の画像のまま使えます。' }; }
      if (done) return;
      pick = opts.best; if (opts.keep) bg = 'color'; // 白いふちの違いは白い背景では見えない
      ok.disabled = false; draw();
    }, 60);
  });
}
