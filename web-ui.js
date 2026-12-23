export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'html') el.innerHTML = v; // 固定文字列のみに使う
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function mount(root, ...kids) {
  root.replaceChildren();
  append(root, kids);
}

let toastTimer;
export function toast(msg, isError = false) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = h('div', { class: `toast${isError ? ' error' : ''}`, role: 'status' }, msg);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), isError ? 5000 : 2600);
}

export function modal({ title, content, actions = [], onClose }) {
  const prev = document.activeElement;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); onClose && onClose(); prev && prev.focus && prev.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('h2', null, title),
    content,
    actions.length ? h('div', { class: 'actions' }, actions.map((a) =>
      h('button', { class: `btn ${a.kind || ''}`, type: 'button', onclick: async (e) => {
        if (a.onClick) {
          // 二重送信を防ぐため処理中は押せなくし、終わったら必ず戻す。
          // e.currentTarget は処理の途中（await の後）で消えるので、先にボタンを覚えておく
          const btn = e.currentTarget;
          btn.disabled = true;
          try { const keep = await a.onClick(close); if (keep !== true) close(); }
          finally { btn.disabled = false; }
        } else close();
      } }, a.label))) : null);
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(); } }, box);
  document.body.append(back);
  document.addEventListener('keydown', onKey);
  const first = box.querySelector('input, select, textarea, button');
  first && first.focus();
  return { close, box };
}

export function confirmDialog(title, text, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title,
      content: h('p', { style: { whiteSpace: 'pre-line' } }, text),
      actions: [
        { label: 'キャンセル', kind: 'btn-ghost', onClick: () => { done = true; resolve(false); } },
        { label: okLabel, kind: danger ? 'btn-danger' : 'btn-primary', onClick: () => { done = true; resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* noop */ } },
};

export const toHHMM = (m) => {
  if (m == null) return '--:--';
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
};
export const fromHHMM = (s) => { const [a, b] = String(s).split(':').map(Number); return a * 60 + (b || 0); };

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

export function formatDate(s) {
  if (!s) return '';
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return s;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`;
}

export function formatUpdated(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 画像を縮小して data URL にする（ロゴ用）
export function resizeImage(file, max = 256) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (file.type === 'image/svg+xml') {
      if (file.size > 200_000) return reject(new Error('SVGファイルが大きすぎます'));
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('画像を読み込めませんでした'));
      return r.readAsDataURL(file);
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = url;
  });
}

// 画面が表示されている間だけ定期実行する
export function poller(fn, ms) {
  let timer = null;
  const tick = async () => {
    timer = null;
    if (document.visibilityState === 'visible') { try { await fn(); } catch { /* 次回に再試行 */ } }
    timer = setTimeout(tick, ms);
  };
  const onVis = () => { if (document.visibilityState === 'visible' && timer) { clearTimeout(timer); tick(); } };
  document.addEventListener('visibilitychange', onVis);
  timer = setTimeout(tick, ms);
  return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
}

// 自動更新はしない。別のアプリなどから一定時間（初期値5分）たって画面に戻ってきたときだけ、1回だけ確認する
export function resumeCheck(fn, staleMs = 5 * 60 * 1000) {
  let hiddenAt = null;
  const onVis = async () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt >= staleMs) { hiddenAt = null; try { await fn(); } catch { /* 次の操作で再試行 */ } }
  };
  document.addEventListener('visibilitychange', onVis);
  return () => document.removeEventListener('visibilitychange', onVis);
}

// 最後に情報を取得した時刻（「更新」ボタンに表示する）
let LAST_FETCH = null;
export const markFetched = () => { LAST_FETCH = new Date(); document.querySelectorAll('.rf-time').forEach((el) => { el.textContent = fetchedText(); }); };
const fetchedText = () => (LAST_FETCH ? `${toHHMM(LAST_FETCH.getHours() * 60 + LAST_FETCH.getMinutes())}時点` : '');

// 「更新」ボタン（取得した時刻つき）。スマホでは画面の右下に浮かべて常に見える位置に置く。押すと onRefresh（変化があれば true を返す）を呼ぶ
export function refreshButton(onRefresh, { withNav = false } = {}) {
  const btn = h('button', { class: `refresh-fab${withNav ? ' with-nav' : ''} no-print`, type: 'button', 'aria-label': '最新の情報に更新' },
    h('span', { class: 'rf-icon', 'aria-hidden': 'true' }, '↻'), h('span', { class: 'rf-label' }, '更新'), h('span', { class: 'rf-time' }, fetchedText()));
  btn.onclick = async () => {
    if (btn.disabled) return;
    btn.disabled = true; btn.classList.add('busy');
    try { const changed = await onRefresh(); markFetched(); toast(changed ? '最新の情報に更新しました' : '最新の情報です'); }
    catch (e) { toast(e.message || '更新できませんでした。通信状況を確認してください', true); }
    finally { btn.disabled = false; btn.classList.remove('busy'); }
  };
  return btn;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました'); }
  catch { toast('コピーできませんでした。長押しで選択してください', true); }
}

export async function run(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(e.message || 'エラーが発生しました', true);
    return undefined;
  }
}

// ---------- アイコン（線画・currentColor） ----------
const ICONS = {
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 10h18"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.2A7 7 0 0 1 19 9.8C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
  list: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 9.5h17M3.5 14.5h17M9 9.5v10.5"/>',
  medal: '<path d="M8.5 3h3l1.5 5M15.5 3h-3"/><circle cx="12" cy="14.5" r="5.8"/><path d="M12 11.8v5.4M10.6 13l1.4-1.2"/>',
  trophy: '<path d="M8 3.5h8v5.5a4 4 0 0 1-8 0V3.5z"/><path d="M16 5h3.5v1.5A3.5 3.5 0 0 1 16 10M8 5H4.5v1.5A3.5 3.5 0 0 0 8 10M12 13v4M8.5 20.5h7M10 17h4"/>',
  shield: '<path d="M12 3l7.5 3v5.4c0 4.4-3.1 8-7.5 9.6-4.4-1.6-7.5-5.2-7.5-9.6V6L12 3z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  star: '<path d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8z" fill="currentColor"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8"/><path d="M5 12.5v6a2.5 2.5 0 0 0 2.5 2.5h9a2.5 2.5 0 0 0 2.5-2.5v-6"/>',
  more: '<circle cx="5.5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="18.5" cy="12" r="1.6" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9.5 6l6 6-6 6"/>',
  bag: '<path d="M5.5 8h13l-1 12.5h-11z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  car: '<path d="M5 16.5h14v-4l-2-5H7l-2 5z"/><circle cx="8" cy="16.5" r="1.6"/><circle cx="16" cy="16.5" r="1.6"/><path d="M5 12.5h14"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5l3.8 2.8-1.5 4.4H9.7l-1.5-4.4z"/><path d="M12 3v4.5M20.6 9.6l-4.8.7M17.3 19.4l-3-4.7M6.7 19.4l3-4.7M3.4 9.6l4.8.7"/>',
};

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = `ico ${cls}`.trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}

// ---------- 下からせり上がるシート ----------
export function sheet({ title, content }) {
  const prev = document.activeElement;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev && prev.focus && prev.focus(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const body = h('div', { class: 'sheet-body' });
  const box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }),
    h('div', { class: 'sheet-head' }, h('h2', null, title), h('span', { class: 'spacer' }),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '閉じる', onclick: () => close() }, icon('close'))),
    body);
  const back = h('div', { class: 'sheet-back', onclick: (e) => { if (e.target === back) close(); } }, box);
  mount(body, typeof content === 'function' ? content(close) : content);
  document.body.append(back);
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', onKey);
  const first = box.querySelector('input, button.pick');
  first && first.focus();
  return { close, body };
}

// バナー画像を縮小して data URL にする（透過部分は白で塗り、JPEG で保存）
export function resizeBanner(file, maxW = 1200, maxH = 600) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (!/^image\//.test(file.type)) return reject(new Error('画像ファイルを選んでください'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width, maxH / img.height);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.88;
      let out = c.toDataURL('image/jpeg', q);
      while (out.length > 600_000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      resolve(out);
    };
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = url;
  });
}

// 利用マニュアル（PDF）。manuals フォルダのファイルを、アプリと同じアドレスから配信する
export const MANUALS = {
  parents: { href: '/INFINEX_manual_parents.pdf', title: '保護者マニュアル', desc: '日程・結果・順位表・トーナメント表の見かた' },
  team: { href: '/INFINEX_manual_team.pdf', title: 'チーム関係者マニュアル', desc: '試合結果の入力（仮登録）のしかた' },
  scorer: { href: '/INFINEX_manual_scorer.pdf', title: '大会運営者・スコア管理者マニュアル', desc: 'スコアの登録・修正、SNS画像の出力、忘れ物の登録' },
  fees: { href: '/INFINEX_manual_fees.pdf', title: '参加費・領収書マニュアル', desc: '参加費の受け取りの記録と、領収書の発行（印刷・QR・LINE）' },
  organizer: { href: '/INFINEX_manual_organizer.pdf', title: '大会管理者マニュアル', desc: '大会の作成から当日の運営、資料の出力まで' },
  superadmin: { href: '/INFINEX_manual_superadmin.pdf', title: '全体管理者マニュアル', desc: 'アカウントの管理、テンプレートの公開' },
};
export const manualLink = (key, label, cls = 'manual-link') => h('a', { class: cls, href: MANUALS[key].href, target: '_blank', rel: 'noopener' }, '📖 ', label || MANUALS[key].title);

// ポップアップ（中央の入力欄・下から出る入力欄）がすべて閉じられるように
export function closeOverlays() {
  if (!document.querySelector('.modal-back, .sheet-back')) return false;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  return true;
}

// ===== 画像の保存（スマホ・タブレットは共有の画面から「画像を保存」で写真へ。パソコンはダウンロード） =====
const isMobileLike = () => /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
function dataUrlToFile(dataUrl, name) {
  const [head, b64] = dataUrl.split(',');
  const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], name, { type });
}
const safeName = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_');
function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
// canvases：保存するキャンバス（1枚または複数）、baseName：ファイル名のもと
export async function saveImages(canvases, baseName) {
  const list = Array.isArray(canvases) ? canvases : [canvases];
  // 共有はタップの直後に呼ぶ必要があるため、画像の変換は同期で行う
  const files = list.map((c, i) => dataUrlToFile(c.toDataURL('image/jpeg', 0.92), `${safeName(baseName)}${list.length > 1 ? `_${i + 1}` : ''}.jpg`));
  if (isMobileLike() && navigator.canShare && navigator.canShare({ files })) {
    try {
      await navigator.share({ files });
      toast('保存しました（共有の画面で「画像を保存」を選ぶと、写真に入ります）');
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false; // 共有の画面を閉じた
      // タップから時間がたって共有できないときは、もう一度押してもらう
      return new Promise((resolve) => {
        const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
          h('h2', null, '画像の準備ができました'),
          h('p', null, `${files.length}枚の画像を保存します。下のボタンを押して、共有の画面で「画像を保存」を選んでください。`),
          h('div', { class: 'actions' },
            h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { back.remove(); resolve(false); } }, 'やめる'),
            h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { back.remove(); try { await navigator.share({ files }); resolve(true); } catch { files.forEach(downloadFile); resolve(true); } } }, '写真に保存する'))));
        document.body.append(back);
      });
    }
  }
  files.forEach((f, i) => setTimeout(() => downloadFile(f), i * 400));
  toast(files.length > 1 ? `${files.length}枚の画像を保存しました` : '画像を保存しました');
  return true;
}

// ===== 入力欄を押したら、キーボードに隠れないよう画面の中央へ移動（スマホ・タブレット） =====
if (typeof document !== 'undefined' && typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0)) {
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || /^(file|checkbox|radio|button|submit)$/.test(el.type)) return;
    const center = () => { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* 古い端末 */ } };
    setTimeout(center, 320); // キーボードが出てから
    if (window.visualViewport) {
      const onResize = () => { center(); window.visualViewport.removeEventListener('resize', onResize); };
      window.visualViewport.addEventListener('resize', onResize);
      setTimeout(() => window.visualViewport.removeEventListener('resize', onResize), 1500);
    }
  });
}

// 得点の入力：0〜99の整数にそろえる（全角数字も半角に。先頭の0・小数点・記号は取り除く）
export function cleanScore(v) {
  const m = String(v ?? '').replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)).match(/[0-9]+/);
  const s = m ? m[0] : '';
  if (s === '') return '';
  return String(Math.min(99, parseInt(s, 10)));
}

// ===== 上部のボタン：パソコンでは横に並べ、スマホでは［メニュー］1つにまとめる =====
// actions：[{ label, onClick } または { label, href }]、who：メニューの上に出す「ログイン中の人」
// 上の帯の［？］（スマホ用）。右下に浮かせると［入力］などのボタンに重なるため、帯の中に置く。押すと「使い方を聞く」を開く
export const headHelp = () => h('button', { class: 'btn btn-sm head-help no-print', type: 'button', 'aria-label': '使い方を聞く', title: '使い方を聞く',
  onclick: () => import('./web-help.js').then((m) => m.openHelp()).catch(() => toast('開けませんでした。通信状況を確認してください', true)) }, '?');

export function headActions(actions, who) {
  const list = actions.filter(Boolean);
  const mk = (a, cls) => a.href
    ? h('a', { class: cls, href: a.href, target: '_blank', rel: 'noopener', style: { textDecoration: 'none' } }, a.label)
    : h('button', { class: cls, type: 'button', onclick: a.onClick }, a.label);
  const open = () => {
    const close = () => document.querySelector('.sheet-back')?.remove();
    sheet({ title: 'メニュー', content: h('div', { class: 'head-menu-list' },
      who ? h('p', { class: 'muted small', style: { margin: '0 0 6px' } }, who) : null,
      list.map((a) => { const el = mk(a, 'btn btn-block'); if (!a.href) el.onclick = (e) => { close(); a.onClick(e); }; return el; })) });
  };
  return [
    h('span', { class: 'head-actions' }, list.map((a) => mk(a, a.cls || 'btn btn-sm'))),
    h('button', { class: 'btn btn-sm head-menu-btn', type: 'button', 'aria-label': 'メニューを開く', onclick: open },
      h('span', { 'aria-hidden': 'true', style: { fontSize: '1.05em', lineHeight: 1 } }, '☰'), h('span', { class: 'head-menu-l' }, 'メニュー')),
  ];
}

// ===== 写真の縮小（忘れ物など）：iPhone・iPadの高画素の写真でも失敗しにくいように =====
// 1. メモリを使いすぎない読み込み（createImageBitmap）→ だめなら従来の読み込み
// 2. 長い辺を maxSide に縮め、上限（limit）に収まるまで画質と大きさを段階的に下げて JPEG にする
async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* 下の方法で読み込む */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('写真を読み込めませんでした。別の写真を選ぶか、カメラで撮り直してください')); };
    img.src = url;
  });
}
export async function resizePhoto(file, maxSide = 1280, limit = 450_000) {
  if (!file) return null;
  if (file.type && !/^image\//.test(file.type)) throw new Error('写真（画像）のファイルを選んでください');
  const bmp = await loadBitmap(file);
  const W0 = bmp.width, H0 = bmp.height;
  if (!W0 || !H0) throw new Error('写真を読み込めませんでした。別の写真を選んでください');
  let side = maxSide;
  for (let tries = 0; tries < 6; tries++) {
    const scale = Math.min(1, side / Math.max(W0, H0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W0 * scale)); c.height = Math.max(1, Math.round(H0 * scale));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.7, 0.58, 0.46]) {
      const out = c.toDataURL('image/jpeg', q);
      if (out.length <= limit) { if (bmp.close) bmp.close(); return out; }
    }
    side = Math.round(side * 0.75); // まだ大きいときは、さらに小さくする
  }
  if (bmp.close) bmp.close();
  throw new Error('写真を小さくできませんでした。別の写真を選んでください');
}

// ===== LINEで送る（LINEの共有の画面を開き、送り先を選ぶだけで送れる） =====
export const lineShareUrl = (text) => `https://line.me/R/share?text=${encodeURIComponent(text)}`;
export function lineButton(text, label = 'LINEで送る', cls = 'btn btn-line') {
  return h('a', { class: cls, href: lineShareUrl(text), target: '_blank', rel: 'noopener', 'aria-label': `${label}（LINEが開きます）` },
    h('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true' }, h('path', { fill: 'currentColor', d: 'M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.5s5.8-3.4 7.9-5.8C21.4 14.4 22 12.8 22 11c0-4.4-4.5-8-10-8z' })),
    h('span', null, label));
}

// スクリーンショット用：表や図の全体を、画面1枚に収まる大きさで表示する（途中で切れないように）
export function fitView(src, title = '') {
  const stage = src.cloneNode(true);
  stage.removeAttribute('id');
  stage.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
  stage.querySelectorAll('details').forEach((x) => { x.open = true; });
  if (stage.tagName === 'DETAILS') stage.open = true;
  const box = h('div', { class: 'fit-stage' }, title ? h('div', { class: 'fit-title' }, title) : null, stage);
  const area = h('div', { class: 'fit-area' }, box);
  const close = () => { back.remove(); window.removeEventListener('resize', place); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'fit-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${title || '表'}（全体表示）` },
    h('div', { class: 'fit-bar' },
      h('span', null, 'この画面をスクリーンショットしてください。スマホは横向きにすると大きく写ります。'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: close }, '閉じる')),
    area);
  function place() {
    box.style.transform = 'none';
    const w = box.scrollWidth, hh = box.scrollHeight;
    const aw = area.clientWidth, ah = area.clientHeight;
    const s = Math.min(aw / w, ah / hh, 1.6);
    box.style.transform = `scale(${s})`;
    box.style.left = `${Math.max(0, (aw - w * s) / 2)}px`;
    box.style.top = `${Math.max(0, (ah - hh * s) / 2)}px`;
  }
  document.body.append(back);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', place);
  requestAnimationFrame(place);
  setTimeout(place, 300); // 画像（ロゴ）の読み込み後にもう一度
  return close;
}

// 大会の状態のバッジ（開催中・公開中・準備中・終了をひと目で見分けられる色）
export const STATE_LABEL = { draft: '準備中', published: '公開中', live: '開催中', finished: '終了' };
export function stateBadge(status, big) {
  return h('span', { class: `state-badge s-${status || 'draft'}${big ? ' big' : ''}` }, status === 'live' ? h('i', { class: 'dot' }) : null, STATE_LABEL[status] || '準備中');
}
// 一覧の並び：開催中 → 公開中（日付の近い順）→ 準備中 → 終了（新しい順）
export function sortByState(list) {
  const rank = { live: 0, published: 1, draft: 2, finished: 3 };
  return [...list].sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2)
    || (a.status === 'finished' ? String(b.date || '').localeCompare(String(a.date || '')) : String(a.date || '').localeCompare(String(b.date || ''))));
}
// ---------- 大会を日付の順に並べる（アジェンダ：日付の見出し＋その日の大会） ----------
// 今日より前に終わった大会・終了した大会は下の「過去の大会」にまとめ、日付のない大会は「日付未定」に。
// 何日間かの大会で、いま開催中のものは「今日」の欄に出す
const WD = '日月火水木金土';
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dOf = (s) => new Date(`${s}T00:00:00`);
const addD = (s, n) => { const d = dOf(s); d.setDate(d.getDate() + n); return ymdOf(d); };
const diffD = (a, b) => Math.round((dOf(b) - dOf(a)) / 86400000);
export function agendaList(list, item, { emptyText = '大会はまだありません。', pastLabel = '過去の大会' } = {}) {
  const today = todayStr();
  const endOf = (t) => (t.end_date && t.end_date > t.date ? t.end_date : t.date);
  const undated = list.filter((t) => !t.date);
  const past = list.filter((t) => t.date && (t.status === 'finished' || endOf(t) < today))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const upcoming = list.filter((t) => t.date && !past.includes(t));
  // 表示する日：開催中（今日が期間の中）なら今日、それ以外は開始日
  const dayOfT = (t) => (t.date <= today && endOf(t) >= today ? today : t.date);
  const byDay = new Map();
  for (const t of upcoming) { const d = dayOfT(t); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(t); }
  for (const arr of byDay.values()) arr.sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0) || String(a.name).localeCompare(String(b.name), 'ja'));
  if (!byDay.has(today)) byDay.set(today, []); // 今日の欄はいつも出す（予定なしでも）
  const days = [...byDay.keys()].sort();
  const rel = (d) => { const n = diffD(today, d); return n === 0 ? '今日' : n === 1 ? '明日' : n > 1 && n < 7 ? `${n}日後` : ''; };
  const md = (d) => { const x = dOf(d); return `${x.getMonth() + 1}月${x.getDate()}日`; };
  const multi = (t) => (endOf(t) > t.date ? `${diffD(t.date, endOf(t)) + 1}日間（${md(t.date)}〜${md(endOf(t))}）` : '');
  const dayRow = (d, ts, { pastRow = false } = {}) => {
    const x = dOf(d), r = pastRow ? '' : rel(d), wd = x.getDay();
    return h('div', { class: `ag-day${d === today && !pastRow ? ' is-today' : ''}`, id: pastRow ? null : `ag-${d}` },
      h('div', { class: `ag-date${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}` },
        r ? h('span', { class: 'ag-rel' }, r) : null,
        h('b', null, x.getDate()), h('span', { class: 'ag-wd' }, `${WD[wd]}曜`)),
      h('div', { class: 'ag-items' }, ts.length ? ts.map((t) => h('div', { class: 'ag-item' },
        multi(t) ? h('span', { class: 'ag-span' }, t.date < d ? `開催中・${diffD(t.date, d) + 1}日目／${multi(t)}` : multi(t)) : null,
        item(t))) : h('p', { class: 'ag-none' }, 'この日の大会はありません')));
  };
  const out = [];
  // 2週間の帯：大会のある日に印。押すとその日へ
  const strip = [];
  for (let i = 0; i < 14; i++) {
    const d = addD(today, i), x = dOf(d), n = (byDay.get(d) || []).length, wd = x.getDay();
    strip.push(h('button', { type: 'button', class: `ag-chip${i === 0 ? ' today' : ''}${n ? ' has' : ''}${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}`, disabled: !n && i !== 0,
      onclick: () => { const el = document.getElementById(`ag-${d}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
      h('span', { class: 'ag-chip-wd' }, i === 0 ? '今日' : WD[wd]), h('b', null, x.getDate()), h('i', { class: 'ag-dot', 'aria-label': n ? `大会${n}件` : '' }, n ? (n > 1 ? `●${n}` : '●') : '')));
  }
  out.push(h('div', { class: 'ag-strip', role: 'group', 'aria-label': 'これからの2週間' }, strip));
  let month = '';
  let prev = null;
  for (const d of days) {
    const m = d.slice(0, 7);
    if (m !== month) { month = m; prev = null; out.push(h('h3', { class: 'ag-month' }, `${Number(m.slice(0, 4))}年${Number(m.slice(5))}月`)); }
    // 同じ月の中で、大会のない日が続くところは1行にまとめる
    if (prev) {
      const gap = diffD(prev, d) - 1;
      if (gap >= 1) out.push(h('div', { class: 'ag-gap' }, gap === 1 ? `${md(addD(prev, 1))}　予定なし` : `${md(addD(prev, 1))}〜${dOf(addD(d, -1)).getDate()}日　予定なし`));
    }
    out.push(dayRow(d, byDay.get(d)));
    prev = d;
  }
  if (undated.length) out.push(h('h3', { class: 'ag-month' }, '日付未定'), h('div', { class: 'ag-day' }, h('div', { class: 'ag-date' }, h('b', null, '—')), h('div', { class: 'ag-items' }, undated.map((t) => h('div', { class: 'ag-item' }, item(t))))));
  if (past.length) {
    const pm = new Map();
    for (const t of past) { const k = t.date.slice(0, 7); if (!pm.has(k)) pm.set(k, new Map()); const dm = pm.get(k); if (!dm.has(t.date)) dm.set(t.date, []); dm.get(t.date).push(t); }
    out.push(h('details', { class: 'ag-past' }, h('summary', null, `${pastLabel}（${past.length}）`),
      [...pm.entries()].flatMap(([k, dm]) => [h('h3', { class: 'ag-month' }, `${Number(k.slice(0, 4))}年${Number(k.slice(5))}月`), ...[...dm.entries()].map(([d, ts]) => dayRow(d, ts, { pastRow: true }))])));
  }
  if (!list.length) out.push(h('p', { class: 'empty' }, emptyText));
  return h('div', { class: 'agenda' }, out);
}

// 期間の表示（11月21日（土）〜 22日（日））
export function periodLabel(t) {
  if (!t.date) return '日付未定';
  if (t.end_date && t.end_date > t.date) return `${formatDate(t.date)} 〜 ${formatDate(t.end_date).replace(/^\d+年/, '')}`;
  return formatDate(t.date);
}
// 大会運営者・スコア管理者の「担当の大会」のカード（ロゴ・状態・期間・会場）
// ---------- カテゴリの年代（U9・U10 など）：取り違えないように、年代ごとに決まった色の札で見せる ----------
// 名前から読み取るだけ（データは変えない）。「Ｕ－１０」のような全角でも読める
export function ageOf(name) {
  const m = String(name || '').normalize('NFKC').match(/U\s*-?\s*(\d{1,2})(?!\d)/i);
  return m ? `U${Number(m[1])}` : null;
}
const AGE_COLORS = { 6: '#475569', 7: '#0e7490', 8: '#4d7c0f', 9: '#c2410c', 10: '#1d4ed8', 11: '#7c3aed', 12: '#be185d', 13: '#0f766e', 14: '#a16207', 15: '#b91c1c' };
const AGE_FALLBACK = ['#334155', '#0f766e', '#9a3412', '#6d28d9'];
export function ageColor(name, i = 0) {
  const a = ageOf(name);
  return (a && AGE_COLORS[Number(a.slice(1))]) || AGE_FALLBACK[(i < 0 ? 0 : i) % AGE_FALLBACK.length];
}
// 札の文字：年代があれば「U10」、名前に続き（例：U10 A）があれば小さく添える。年代が無ければ名前そのもの
function ageLabel(name) {
  const a = ageOf(name);
  if (!a) return [String(name || '').slice(0, 10)];
  const rest = String(name).normalize('NFKC').replace(/U\s*-?\s*\d{1,2}/i, '').replace(/^[\s・\-_/／]+|[\s・\-_/／]+$/g, '');
  return rest ? [a, h('small', null, rest.slice(0, 8))] : [a];
}
// カテゴリの札を並べる。cats が空なら、大会名に年代が入っていればそれを出す
export function catBadges(cats, { size = 'md', fallbackName } = {}) {
  let list = (cats || []).map((c) => (typeof c === 'string' ? c : c.name)).filter(Boolean);
  if (!list.length && ageOf(fallbackName)) list = [ageOf(fallbackName)];
  if (!list.length) return null;
  return h('span', { class: `age-badges ${size}`, role: 'list', 'aria-label': `カテゴリ：${list.join('、')}` },
    list.map((nm, i) => h('span', { class: 'age-badge', role: 'listitem', style: `--age:${ageColor(nm, i)}`, title: nm }, ageLabel(nm))));
}
// 同じ名前の大会が並ぶとき用：名前ごとの数
export function nameCounts(list) {
  const m = new Map();
  for (const t of list || []) { const k = String(t.name || '').normalize('NFKC').replace(/\s+/g, ''); m.set(k, (m.get(k) || 0) + 1); }
  return (t) => m.get(String(t.name || '').normalize('NFKC').replace(/\s+/g, '')) || 0;
}

export function tourCard(t, { onOpen, extra, dup } = {}) {
  const draft = t.ready === false;
  const body = [
    t.logo ? h('img', { class: 'tc-logo', src: t.logo, alt: '' }) : h('span', { class: 'tc-logo ph', 'aria-hidden': 'true' }, icon('trophy')),
    // 1行目：カテゴリ・状態・承認待ちなどを横に並べる。2行目：大会名。3行目：会場（日付は一覧の見出しにある）
    h('span', { class: 'tc-main' },
      h('span', { class: 'tc-top' }, catBadges(t.categories, { size: 'md', fallbackName: t.name }), stateBadge(t.status), extra || null),
      h('strong', { class: 'tc-name' }, t.name),
      dup ? h('span', { class: 'tc-dup' }, '同じ名前の大会があります。カテゴリと日付で確かめてください') : null,
      t.venue || draft ? h('span', { class: 'tc-meta' }, [t.venue, draft ? '公開されると開けます' : ''].filter(Boolean).join('　')) : null),
    draft ? null : h('span', { class: 'tc-go', 'aria-hidden': 'true' }, '›'),
  ];
  return draft ? h('div', { class: `tour-card s-${t.status} is-draft${dup ? ' is-dup' : ''}`, 'aria-disabled': 'true' }, body)
    : h('button', { class: `tour-card s-${t.status}${dup ? ' is-dup' : ''}`, type: 'button', onclick: (e) => {
      // 押した大会がどれか、すぐに分かるように：押したカードに「開いています…」、ほかのカードは薄くして押せなくする
      const btn = e.currentTarget;
      if (btn.classList.contains('is-opening')) return;
      const list = btn.closest('.agenda, .tour-list');
      if (list) list.querySelectorAll('.tour-card').forEach((c) => { if (c !== btn) c.classList.add('is-dim'); });
      btn.classList.add('is-opening'); btn.setAttribute('aria-busy', 'true');
      const go = btn.querySelector('.tc-go'); if (go) go.textContent = '開いています…';
      // 開けなかったとき（通信の失敗など）は元に戻す
      setTimeout(() => { if (btn.isConnected) { btn.classList.remove('is-opening'); btn.removeAttribute('aria-busy'); if (go) go.textContent = '›'; if (list) list.querySelectorAll('.is-dim').forEach((c) => c.classList.remove('is-dim')); } }, 15000);
      onOpen && onOpen(e);
    } }, body);
}

// 会場の地図（Googleマップ）：住所があれば住所で、無ければ会場名で探す
export function venueAddressOf(t) {
  const st = (t && t.settings) || {};
  const zip = t.venueZip || st.venueZip || '';
  const addr = t.venueAddress || st.venueAddress || '';
  return { zip, addr };
}
export function mapUrl(t) {
  const { addr } = venueAddressOf(t);
  const q = addr || (t && t.venue) || '';
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

// iPhone（特にホーム画面に追加したアプリ）では、キーボードや印刷の画面を閉じたあと、
// 画面の下に固定したメニュー・［更新］・［?］が画面の途中に浮いたまま残ることがある。
// 閉じたのを見つけたら、画面を1回だけ動かして元の位置に戻す
export function fixFloating() {
  const x = window.scrollX, y = window.scrollY;
  window.scrollTo(x, y + 1);
  requestAnimationFrame(() => window.scrollTo(x, y));
}
if (typeof window !== 'undefined' && !window.__fixFloating) {
  window.__fixFloating = true;
  const isField = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  document.addEventListener('focusout', (e) => { if (isField(e.target)) setTimeout(() => { if (!isField(document.activeElement)) fixFloating(); }, 150); });
  if (window.visualViewport) {
    let last = window.visualViewport.height;
    window.visualViewport.addEventListener('resize', () => {
      const now = window.visualViewport.height;
      if (now > last + 80) setTimeout(fixFloating, 80); // キーボードが閉じた
      last = now;
    });
  }
  window.addEventListener('pageshow', () => setTimeout(fixFloating, 50));
}
