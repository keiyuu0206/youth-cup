// 結果一覧（ポスター）：最終順位・参加チームの一覧を、SNS用の画像（PNG）や PDF にする
// ブラウザの Canvas で直接描く（外部のサービスは使わない）
import { h, mount, modal, toast, run, resizeBanner, saveImages, toHHMM } from './web-ui.js';
import { api } from './web-api.js';
import { teamMap, codeMap, sideInfo, courtName, dayOf, dayLabel, dayDate, isRankLeague, winnerSide } from './web-views.js';
import { runPrint } from './web-print.js';

const SIZES = {
  sns: { label: '投稿（縦 4:5）', w: 1080, h: 1350 },
  square: { label: '投稿（正方形 1:1）', w: 1080, h: 1080 },
  a4: { label: 'A4縦（印刷用）', w: 1654, h: 2339 },
  story: { label: 'ストーリー（9:16）', w: 1080, h: 1920 },
  reel: { label: 'リール（9:16）', w: 1080, h: 1920 },
};
const SNS_SIZE_OPTS = [['sns', '投稿（縦 4:5）'], ['square', '投稿（正方形 1:1）'], ['story', 'ストーリー（9:16）'], ['reel', 'リール（9:16）']];
const ACCENTS = { lime: ['ライム', '#c8ff3d'], red: ['赤', '#ff3b45'], gold: ['金', '#f5c542'], white: ['白', '#ffffff'] };
const FONT = "'Noto Sans CJK JP', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Meiryo', sans-serif";

const loadImg = (src) => new Promise((resolve) => {
  if (!src) return resolve(null);
  const im = new Image();
  im.onload = () => resolve(im);
  im.onerror = () => resolve(null);
  im.src = src;
});

// ロゴの明るさ（色のある部分の平均）。黒いロゴを暗い背景に、白いロゴを明るい背景に置くと見えなくなるため、
// 見えにくいときだけロゴの後ろに丸い台紙を敷く。'dark'＝ほぼ黒、'light'＝ほぼ白、''＝そのままで見える
function logoTone(img) {
  if (img._tone !== undefined) return img._tone;
  let tone = '';
  try {
    const n = 48, c = document.createElement('canvas'); c.width = n; c.height = n;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data;
    let cnt = 0, sum = 0, see = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 60) continue;
      // 一番明るい色の成分（赤や青のロゴは暗い背景でも見えるので「暗い」に数えない）と、一番暗い成分
      const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]);
      cnt++;
      if (hi < 70) sum++; // ほぼ黒
      if (lo > 215) see++; // ほぼ白
    }
    if (cnt > n * n * 0.04) {
      if (sum / cnt > 0.8) tone = 'dark';
      else if (see / cnt > 0.8) tone = 'light';
    }
  } catch { tone = ''; }
  img._tone = tone;
  return tone;
}
// ロゴを描く。背景（onLight＝明るい背景）で見えにくいロゴは、丸い台紙の上に少し小さく描く
function drawLogoFit(ctx, img, cx, cy, size, onLight) {
  const tone = logoTone(img);
  const need = onLight ? tone === 'light' : tone === 'dark';
  let s = size;
  if (need) {
    ctx.save(); ctx.fillStyle = onLight ? '#1c1917' : '#ffffff';
    ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    s = size * 0.68;
  }
  const k = Math.min(s / img.width, s / img.height);
  ctx.drawImage(img, cx - (img.width * k) / 2, cy - (img.height * k) / 2, img.width * k, img.height * k);
}

// 一覧に載せる行（番号・チーム）
function rowsOf(cat, kind) {
  const tm = teamMap(cat);
  if (kind === 'ranking') return (cat.finalRanking || []).filter((r) => tm[r.teamId]).map((r) => ({ no: r.rank, team: tm[r.teamId] }));
  const groups = [...new Set(cat.teams.map((x) => x.group_label || ''))].sort();
  const list = groups.flatMap((g) => cat.teams.filter((x) => (x.group_label || '') === g));
  return list.map((team, i) => ({ no: i + 1, team }));
}

// 黒い迷彩風の背景（毎回同じ模様になるよう、決まった順番の乱数で描く）
function background(ctx, W, H) {
  ctx.fillStyle = '#0b0c0c'; ctx.fillRect(0, 0, W, H);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const tones = ['#141616', '#1b1d1d', '#222524', '#101111'];
  for (let i = 0; i < Math.round((W * H) / 9000); i++) {
    ctx.fillStyle = tones[i % tones.length];
    ctx.beginPath();
    const x = rnd() * W, y = rnd() * H, r = 30 + rnd() * 90;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2, rr = r * (0.55 + rnd() * 0.6);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.75;
      k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  // 上下を少し暗く
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(0.25, 'rgba(0,0,0,0)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// 文字が幅に収まるよう、文字の大きさを下げる
// 文字の幅：iPhone・iPad（Safari）では、絵文字（♾️ など）を含む文字列の幅が正しく測れないことがあるため、
// 絵文字を同じくらいの幅の文字に置き換えて測る
const EMOJI = /\p{Extended_Pictographic}/gu;
const measureW = (ctx, text) => ctx.measureText(String(text ?? '').replace(/\uFE0F/g, '').replace(EMOJI, '■')).width;
// 中央そろえで描く：ブラウザの中央そろえに頼らず、自分で測った幅から左端を決めて描く（Safariで右にずれるのを防ぐ）
function fillCenter(ctx, text, cx, y) {
  const w = measureW(ctx, text);
  const a = ctx.textAlign;
  ctx.textAlign = 'left';
  ctx.fillText(String(text ?? ''), cx - w / 2, y);
  ctx.textAlign = a;
}

function fitFont(ctx, text, maxW, size, weight = 900, min = 10) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (measureW(ctx, text) > maxW && s > min) { s -= 1; ctx.font = `${weight} ${s}px ${FONT}`; }
  return s;
}

// 描き直しが重なっても崩れないよう、見えないキャンバスで描き終えてから画面のキャンバスに写す
function latestPainter(canvas) {
  let gen = 0;
  return async (drawFn) => {
    const my = ++gen;
    const off = document.createElement('canvas');
    const r = await drawFn(off);
    if (my !== gen) return null; // もっと新しい描き直しが始まっている
    canvas.width = off.width; canvas.height = off.height;
    canvas.getContext('2d').drawImage(off, 0, 0);
    return r;
  };
}

// ===== Instagram向けのデザイン（共通の部品） =====
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
// 背景：黒地に、右上からのアクセントの光と、薄いピッチのライン
function bgModern(ctx, W, H, accent) {
  ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.96, H * 0.02, 0, W * 0.96, H * 0.02, W * 0.95);
  g.addColorStop(0, hexA(accent, 0.34)); g.addColorStop(0.42, hexA(accent, 0.08)); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.07; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(2, W * 0.004);
  ctx.beginPath(); ctx.arc(W * 0.93, W * 0.2, W * 0.34, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W * 0.93, -10); ctx.lineTo(W * 0.93, W * 0.8); ctx.stroke();
  ctx.restore();
  const v = ctx.createLinearGradient(0, H * 0.7, 0, H); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v; ctx.fillRect(0, H * 0.7, W, H * 0.3);
}
// 見出し：大会名を小さく、見出し（「U11 最終結果」など）を大きく左上に。見出しの下の位置を返す
async function headModern(ctx, W, u, t, o, accent, topPad) {
  const pad = 64 * u; let y = topPad; let x = pad;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const logo = o.showLogo && t.logo ? await loadImg(t.logo) : null;
  if (logo) { const s = 54 * u; const k = Math.min(s / logo.width, s / logo.height); ctx.drawImage(logo, x, y - 42 * u, logo.width * k, logo.height * k); x += s + 14 * u; }
  const title = o.title || t.name || '';
  const ts = fitFont(ctx, title, W - pad - x, 30 * u, 700, 16 * u);
  ctx.fillStyle = '#d6d3d1'; ctx.font = `700 ${ts}px ${FONT}`; ctx.fillText(title, x, y);
  y += 24 * u;
  const head = o.subtitle || '';
  const hs = fitFont(ctx, head, W - pad * 2, 98 * u, 900, 34 * u);
  ctx.fillStyle = '#ffffff'; ctx.font = `900 ${hs}px ${FONT}`; ctx.fillText(head, pad, y + hs * 0.94);
  y += hs * 0.94 + 26 * u;
  ctx.fillStyle = accent; ctx.fillRect(pad, y, 132 * u, 10 * u);
  return y + 10 * u + 34 * u;
}
function footModern(ctx, W, H, u, o, accent, lift = 0) {
  const pad = 64 * u; const base = H - lift;
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = Math.max(1, 1.5 * u);
  ctx.beginPath(); ctx.moveTo(pad, base - 80 * u); ctx.lineTo(W - pad, base - 80 * u); ctx.stroke();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = `900 ${22 * u}px ${FONT}`;
  ctx.fillText('INFINEX', W - pad, base - 44 * u);
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.72)';
  const fs = fitFont(ctx, o.footer || '', W - pad * 2 - 170 * u, 22 * u, 700, 12 * u); ctx.font = `700 ${fs}px ${FONT}`;
  ctx.fillText(o.footer || '', pad, base - 44 * u);
}
// チームのロゴ（無いときは頭文字の丸）
function crestModern(ctx, img, team, cx, cy, size, onLight) {
  if (img) { drawLogoFit(ctx, img, cx, cy, size, onLight); return; }
  ctx.fillStyle = onLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = onLight ? '#0c0a09' : '#e7e5e4'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `900 ${size * 0.46}px ${FONT}`;
  ctx.fillText(team ? [...(team.short_name || team.name)][0] || '' : '', cx, cy + size * 0.03); ctx.textAlign = 'left';
}
// 名前を幅に収めて1行で描く（左そろえ）
function nameFit(ctx, text, x, cy, maxW, size, color, weight = 900, min = 10) {
  const s = fitFont(ctx, text, maxW, size, weight, min);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.font = `${weight} ${s}px ${FONT}`; ctx.fillText(text, x, cy + s * 0.04);
}

export async function drawPoster(canvas, t, cat, o) {
  const { w: W, h: H } = SIZES[o.size] || SIZES.sns;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const accent = (ACCENTS[o.accent] || ACCENTS.lime)[1];
  const u = W / 1080; const pad = 64 * u; const story = o.size === 'story' || o.size === 'reel'; const reel = o.size === 'reel';
  bgModern(ctx, W, H, accent);
  let top = await headModern(ctx, W, u, t, o, accent, story ? 270 * u : 104 * u);
  const lift = reel ? 400 * u : story ? 210 * u : 0; // ストーリーは下部が操作の表示に隠れるので、少し上げる
  const bottom = H - lift - 104 * u;
  const rows = rowsOf(cat, o.kind); const n = rows.length;
  const logos = await Promise.all(rows.map((r) => (o.showTeamLogo ? loadImg(r.team.logo) : null)));
  let rest = rows.map((r, i) => ({ ...r, i }));
  // 最終順位は表彰台の形：優勝を大きなカード、2位・3位を並べたカード
  const podium = o.kind === 'ranking' && n >= 3 && rows[0].no === 1 && rows[1].no === 2 && rows[2].no === 3;
  if (podium) {
    const k = n - 3 > 30 ? 0.72 : n - 3 > 14 ? 0.86 : 1;
    const h1 = 196 * u * k, h2 = 132 * u * k, gap = 14 * u, cw = W - pad * 2;
    ctx.fillStyle = accent; rr(ctx, pad, top, cw, h1, 28 * u); ctx.fill();
    ctx.fillStyle = '#0c0a09'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `900 ${h1 * 0.66}px ${FONT}`; ctx.fillText('1', pad + 34 * u, top + h1 / 2 + h1 * 0.03);
    const c1 = h1 * 0.6; const lx = pad + 34 * u + h1 * 0.5;
    if (o.showTeamLogo) crestModern(ctx, logos[0], rows[0].team, lx + c1 / 2, top + h1 / 2, c1, true);
    const nx = lx + (o.showTeamLogo ? c1 + 24 * u : 0);
    ctx.fillStyle = '#0c0a09'; rr(ctx, nx, top + h1 * 0.16, 92 * u * k, 34 * u * k, 17 * u); ctx.fill();
    ctx.fillStyle = accent; ctx.textAlign = 'center'; ctx.font = `900 ${19 * u * k}px ${FONT}`; ctx.fillText('優勝', nx + 46 * u * k, top + h1 * 0.16 + 18 * u * k);
    nameFit(ctx, rows[0].team.name, nx, top + h1 * 0.62, pad + cw - nx - 28 * u, 58 * u * k, '#0c0a09', 900, 16 * u);
    const w2 = (cw - gap) / 2; const y2 = top + h1 + gap;
    for (let j = 0; j < 2; j++) {
      const x = pad + j * (w2 + gap); const r = rows[j + 1];
      ctx.fillStyle = '#171717'; rr(ctx, x, y2, w2, h2, 22 * u); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = Math.max(1, 1.5 * u); rr(ctx, x, y2, w2, h2, 22 * u); ctx.stroke();
      ctx.fillStyle = accent; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `900 ${h2 * 0.5}px ${FONT}`; ctx.fillText(String(r.no), x + 24 * u, y2 + h2 / 2 + h2 * 0.02);
      const c2 = h2 * 0.54; const l2 = x + 24 * u + h2 * 0.42;
      if (o.showTeamLogo) crestModern(ctx, logos[j + 1], r.team, l2 + c2 / 2, y2 + h2 / 2, c2, false);
      const n2 = l2 + (o.showTeamLogo ? c2 + 16 * u : 0);
      nameFit(ctx, r.team.short_name && [...r.team.name].length > 12 ? r.team.short_name : r.team.name, n2, y2 + h2 / 2, x + w2 - n2 - 18 * u, 34 * u * k, '#ffffff', 900, 12 * u);
    }
    top = y2 + h2 + 26 * u;
    rest = rest.slice(3);
  }
  const m = rest.length;
  let cols = 1;
  if (m) {
    cols = o.cols && o.cols !== 'auto' ? Number(o.cols) : m <= 10 ? 1 : m <= 40 ? 2 : 3;
    const perCol = Math.ceil(m / cols); const colGap = 34 * u;
    const rowH = Math.min((story ? 100 : 78) * u, (bottom - top) / perCol);
    const colW = (W - pad * 2 - colGap * (cols - 1)) / cols;
    const fs = Math.max(12 * u, Math.min(36 * u, rowH * 0.5));
    const noW = fs * 1.7, cs = Math.min(rowH * 0.66, fs * 1.4);
    rest.forEach((r, idx) => {
      const c = Math.floor(idx / perCol), kk = idx % perCol;
      const x = pad + c * (colW + colGap), cy = top + kk * rowH + rowH / 2;
      if (o.myTeam && r.team.id === o.myTeam) { ctx.fillStyle = hexA(accent, 0.2); rr(ctx, x - 8 * u, cy - rowH / 2 + 3, colW + 16 * u, rowH - 6, 12 * u); ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = Math.max(1, 1.2 * u); ctx.beginPath(); ctx.moveTo(x, cy + rowH / 2); ctx.lineTo(x + colW, cy + rowH / 2); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = o.kind === 'ranking' ? '#a8a29e' : accent; ctx.font = `900 ${typeof r.no === 'number' ? fs * 0.9 : fs * 0.5}px ${FONT}`; ctx.fillText(String(r.no), x + noW - 6 * u, cy + fs * 0.03);
      let nx = x + noW + 8 * u;
      if (o.showTeamLogo) { crestModern(ctx, logos[r.i], r.team, nx + cs / 2, cy, cs, false); nx += cs + 14 * u; }
      nameFit(ctx, r.team.name, nx, cy, x + colW - nx - 4 * u, fs, '#f5f5f4', 800, 9 * u);
    });
  } else if (!podium) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `700 ${30 * u}px ${FONT}`;
    ctx.fillText(o.kind === 'ranking' ? 'まだ順位が決まっていません' : 'チームがいません', pad, (top + bottom) / 2);
  }
  footModern(ctx, W, H, u, o, accent, lift);
  return { rows: n, cols };
}

// 結果一覧（ポスター）の画面
export function openResultPoster(t, categories, catId, opts = {}) {
  const cat0 = categories.find((c) => c.id === catId) || categories[0];
  const o = {
    catId: cat0.id, kind: opts.kind || ((cat0.finalRanking || []).length ? 'ranking' : 'teams'), size: 'sns', accent: 'lime', cols: 'auto',
    showLogo: false, showTeamLogo: true,
  };
  const defaults = () => {
    const cat = categories.find((c) => c.id === o.catId);
    o.title = t.name;
    o.subtitle = `${cat.name} ${o.kind === 'ranking' ? '最終結果' : '参加チーム'}`;
    o.footer = [t.venue, t.date].filter(Boolean).join('　');
  };
  defaults();
  const canvas = h('canvas', { class: 'poster-canvas' });
  const info = h('p', { class: 'muted small', style: { margin: 0 } });
  const body = h('div', { class: 'poster' });
  const paint = latestPainter(canvas);
  const redraw = async () => {
    const cat = categories.find((c) => c.id === o.catId);
    const r = await paint((c) => drawPoster(c, t, cat, o));
    if (!r) return;
    info.textContent = r.rows ? `${r.rows}チーム・${r.cols}列で表示しています` : o.kind === 'ranking' ? 'まだ順位が決まっていません（試合の結果が確定すると、決まった順位から表示されます）' : 'チームがいません';
  };
  const sel = (label, key, opts, after) => h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e) => { o[key] = e.target.value; if (after) after(); draw(); redraw(); } },
    opts.map(([v, l, dis]) => h('option', { value: v, selected: o[key] === v, disabled: !!dis }, l))));
  const txt = (label, key) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', value: o[key], oninput: (e) => { o[key] = e.target.value; redraw(); } }));
  const chk = (label, key) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o[key], onchange: (e) => { o[key] = e.target.checked; redraw(); } }), label);
  const draw = () => {
    const cat = categories.find((c) => c.id === o.catId);
    mount(body,
      h('div', { class: 'poster-preview' }, canvas),
      h('div', { class: 'poster-form' },
        categories.length > 1 ? sel('カテゴリ', 'catId', categories.map((c) => [c.id, c.name]), defaults) : null,
        sel('内容', 'kind', [['ranking', `最終順位${(cat.finalRanking || []).length ? '' : '（まだ決まっていません）'}`], ['teams', '参加チーム一覧']], defaults),
        sel('形', 'size', Object.entries(SIZES).map(([k, v]) => [k, v.label])),
        sel('列の数', 'cols', [['auto', '自動'], ['1', '1列'], ['2', '2列'], ['3', '3列']]),
        sel('アクセントの色', 'accent', Object.entries(ACCENTS).map(([k, v]) => [k, v[0]])),
        txt('タイトル', 'title'), txt('サブタイトル（アクセントの色）', 'subtitle'), txt('下部の文字', 'footer'),
        chk('チームのロゴを入れる', 'showTeamLogo'), chk('大会のロゴを入れる', 'showLogo'),
        info));
  };
  draw();
  const fileBase = () => `${t.name}_${categories.find((c) => c.id === o.catId).name}_${o.kind === 'ranking' ? '最終結果' : '参加チーム'}`.replace(/[\\/:*?"<>|\s]+/g, '_');
  modal({
    title: '結果一覧（画像・PDF）',
    content: body,
    actions: [
      { label: '閉じる', kind: 'btn-ghost' },
      { label: 'PDFで保存', kind: '', onClick: async () => {
        const cat = categories.find((c) => c.id === o.catId);
        const c2 = h('canvas');
        await drawPoster(c2, t, cat, { ...o, size: 'a4' });
        const doc = h('div', { class: 'poster-print' }, h('img', { src: c2.toDataURL('image/png'), alt: '' }));
        runPrint(doc, fileBase(), '@page { size: A4 portrait; margin: 0; }');
        return true;
      } },
      { label: '画像を保存', kind: 'btn-primary', onClick: () => { saveImages(canvas, fileBase()); return true; } },
    ],
  });
  redraw();
}


// ======================================================================
// 試合結果（SNS画像）：組ごと・回戦ごとの試合結果を、SNSに投稿しやすい縦長の画像にする
// ======================================================================

const MATCH_ACCENTS = { cyan: ['シアン', '#22d3ee'], magenta: ['マゼンタ', '#e040fb'], lime: ['ライム', '#c8ff3d'], orange: ['オレンジ', '#ff8a1f'], red: ['赤', '#ff3b45'] };
const roundName = (m) => String(m.label || '').replace(m.group_label || '', '').replace(/\s*\d+$/, '').trim() || m.label;

// 出力の範囲：予選リーグの組／リーグ戦の段／決勝の段と回戦
function scopesOf(cat) {
  const out = [];
  const league = cat.matches.filter((m) => m.stage === 'league');
  for (const g of [...new Set(league.map((m) => m.group_label))].sort()) {
    out.push({ key: `L:${g}`, label: `${g}組 予選リーグ`, league: true, filter: (m) => m.stage === 'league' && m.group_label === g });
  }
  const ko = cat.matches.filter((m) => m.stage === 'knockout');
  const minPlace = (name) => Math.min(...ko.filter((m) => (m.group_label || '') === name).map((m) => m.place_w ?? 999));
  const names = [...new Set(ko.map((m) => m.group_label || ''))].sort((a, b) => minPlace(a) - minPlace(b));
  for (const name of names) {
    const list = ko.filter((m) => (m.group_label || '') === name);
    if (list.some(isRankLeague)) { out.push({ key: `R:${name}`, label: name, league: true, filter: (m) => m.stage === 'knockout' && (m.group_label || '') === name }); continue; }
    const rounds = [...new Set([...list].sort((a, b) => a.slot - b.slot).map(roundName))];
    for (const rn of rounds) out.push({ key: `K:${name}:${rn}`, label: `${name || '決勝トーナメント'} ${rn}`, filter: (m) => m.stage === 'knockout' && (m.group_label || '') === name && roundName(m) === rn });
  }
  // 順位決定戦が多い大会（順位トーナメント）：1試合ずつの画像にならないよう、まとめて出せるようにする
  if (ko.length > 1 && (names.length > 1 || ko.some((m) => m.place_w > 1))) {
    out.push({ key: 'KALL', label: names.length > 1 ? 'トーナメント・順位決定戦（すべて）' : 'トーナメント（すべて）', filter: (m) => m.stage === 'knockout' });
    const slots = [...new Set(ko.map((m) => m.slot))].sort((a, b) => a - b);
    for (const sl of slots) {
      const list = ko.filter((m) => m.slot === sl);
      if (list.length < 2) continue;
      out.push({ key: `T:${sl}`, label: `${toHHMM(Math.min(...list.map((m) => m.start_min)))}〜の試合（トーナメント・${list.length}試合）`, filter: (m) => m.stage === 'knockout' && m.slot === sl });
    }
  }
  return out;
}

function matchesOf(cat, o) {
  const sc = scopesOf(cat).find((x) => x.key === o.scope);
  if (!sc) return [];
  return cat.matches.filter(sc.filter).filter((m) => (o.round === 'all' || !sc.league || String(m.round) === String(o.round)) && (!o.onlyDone || m.status === 'confirmed'))
    .sort((a, b) => a.slot - b.slot || a.start_min - b.start_min || a.court - b.court);
}

// 名前を幅に収めて描く（小さくなりすぎるときは2行）
function drawName(ctx, text, x, cy, maxW, fs, align, color, u) {
  ctx.textAlign = align; ctx.fillStyle = color; ctx.textBaseline = 'middle';
  const one = fitFont(ctx, text, maxW, fs, 900, 10 * u);
  if (one >= fs * 0.7 || [...text].length < 6) { ctx.font = `900 ${one}px ${FONT}`; ctx.fillText(text, x, cy); return; }
  const chars = [...text]; const cut = Math.ceil(chars.length / 2);
  const l1 = chars.slice(0, cut).join(''), l2 = chars.slice(cut).join('');
  const s2 = Math.min(fitFont(ctx, l1, maxW, fs * 0.78, 900, 9 * u), fitFont(ctx, l2, maxW, fs * 0.78, 900, 9 * u));
  ctx.font = `900 ${s2}px ${FONT}`; ctx.fillText(l1, x, cy - s2 * 0.55); ctx.fillText(l2, x, cy + s2 * 0.6);
}

function crestAt(ctx, img, team, cx, cy, size, u) {
  if (img) { drawLogoFit(ctx, img, cx, cy, size, false); return; }
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8ecea'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `900 ${size * 0.46}px ${FONT}`;
  ctx.fillText(team ? [...(team.short_name || team.name)][0] : '?', cx, cy + 1);
}

// 写真が無いときの上部：ピッチのラインと斜めのストライプ
function designedTop(ctx, W, topH, accent) {
  const g = ctx.createLinearGradient(0, 0, W, topH);
  g.addColorStop(0, '#0e1513'); g.addColorStop(1, '#16221d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, topH);
  ctx.save();
  ctx.globalAlpha = 0.16; ctx.strokeStyle = accent; ctx.lineWidth = 6;
  const cx = W * 0.78, cy = topH * 0.5, r = topH * 0.36;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, -10); ctx.lineTo(cx, topH + 10); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
  ctx.strokeRect(W * 0.98, topH * 0.18, W * 0.2, topH * 0.64);
  ctx.globalAlpha = 0.1; ctx.fillStyle = accent;
  for (let i = 0; i < 7; i++) { const x0 = W * 0.42 + i * 70; ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + 28, 0); ctx.lineTo(x0 - 140, topH); ctx.lineTo(x0 - 168, topH); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}

async function drawMatchPosterClassic(canvas, t, cat, o, page = 0) {
  const W = 1080, H = 1350, u = 1;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const accent = (MATCH_ACCENTS[o.accent] || MATCH_ACCENTS.cyan)[1];
  const all = matchesOf(cat, o);
  const per = o.perPage === 'all' ? Math.max(3, all.length) : Math.max(3, Math.min(8, Number(o.perPage) || 5));
  const pages = Math.max(1, Math.ceil(all.length / per));
  const list = all.slice(page * per, page * per + per);
  const sponsors = (t.sponsors || []).filter((sp) => sp.img);
  const footH = sponsors.length ? 120 : 70;
  // 試合が多いときは、上部（写真・見出し）を低くして試合のカードに場所を回す
  const topH = per > 6 ? Math.max(420, 600 - (per - 6) * 30) : 600;
  // 全体の背景
  ctx.fillStyle = '#0b0e0d'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.05; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  for (let x = -H; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + H * 0.5, topH - 80); ctx.stroke(); }
  ctx.restore();
  // 上部（写真か、デザイン）。下の端は斜めに切る
  ctx.save();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, topH - 90); ctx.lineTo(0, topH); ctx.closePath(); ctx.clip();
  const photo = o.photoUrl ? await loadImg(o.photoUrl) : null;
  if (photo) {
    const r = Math.max(W / photo.width, topH / photo.height);
    const pw = photo.width * r, ph = photo.height * r;
    ctx.drawImage(photo, W - pw + (pw - W) * 0.15, (topH - ph) / 2, pw, ph);
    const gl = ctx.createLinearGradient(0, 0, W * 0.75, 0);
    gl.addColorStop(0, 'rgba(6,8,8,0.92)'); gl.addColorStop(0.55, 'rgba(6,8,8,0.55)'); gl.addColorStop(1, 'rgba(6,8,8,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, W, topH);
  } else designedTop(ctx, W, topH, accent);
  ctx.restore();
  // 斜めの縁のアクセントの線
  ctx.strokeStyle = accent; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(0, topH + 4); ctx.lineTo(W, topH - 86); ctx.stroke();
  // 文字（左上）
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  let y = 92;
  const tLogo = o.showLogo && t.logo ? await loadImg(t.logo) : null;
  let tx = 60;
  if (tLogo) { const sz = 72; ctx.drawImage(tLogo, 60, y - 56, sz, sz); tx = 60 + sz + 18; }
  const ts = fitFont(ctx, o.title, W * 0.62 - (tx - 60), 50, 900, 24);
  ctx.fillStyle = '#ffffff'; ctx.font = `900 ${ts}px ${FONT}`; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10; ctx.fillText(o.title, tx, y); ctx.shadowBlur = 0;
  y += 190;
  // カテゴリ名（大きく、少し斜体）
  const cs = fitFont(ctx, o.big, W * 0.58, 168, 900, 60);
  ctx.save(); ctx.translate(60, y); ctx.transform(1, 0, -0.12, 1, 0, 0);
  ctx.font = `900 ${cs}px ${FONT}`; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeText(o.big, 0, 0);
  ctx.fillStyle = accent; ctx.fillText(o.big, 0, 0); ctx.restore();
  y += 40;
  // 範囲の帯
  ctx.font = `900 34px ${FONT}`;
  const lw = Math.min(W * 0.62, ctx.measureText(o.scopeText).width + 44);
  ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(60, y, lw, 58, 10); ctx.fill();
  ctx.fillStyle = '#0b0e0d'; ctx.textBaseline = 'middle'; const ps = fitFont(ctx, o.scopeText, lw - 40, 34, 900, 18); ctx.font = `900 ${ps}px ${FONT}`; ctx.fillText(o.scopeText, 82, y + 30);
  y += 94;
  if (o.dateText) { ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.font = `700 28px ${FONT}`; ctx.fillText(o.dateText, 62, y); }
  // 試合のカード
  const areaTop0 = topH + 20, areaBottom = H - footH - 22;
  // 試合数が少ないときは、カードを少し大きくして全体の中央に置く
  const slots = Math.max(list.length, Math.min(per, 3));
  const rowH = Math.min(list.length < per ? 150 : 132, (areaBottom - areaTop0) / slots);
  const areaTop = list.length && list.length < per ? areaTop0 + ((areaBottom - areaTop0) - rowH * list.length) / 2 : areaTop0;
  const tm = teamMap(cat); const cache = { teams: tm, codes: codeMap(cat) };
  const imgs = await Promise.all(list.flatMap((m) => [m.home_team_id, m.away_team_id]).map((id) => (o.showTeamLogo && tm[id] ? loadImg(tm[id].logo) : null)));
  if (!list.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 34px ${FONT}`;
    fillCenter(ctx, o.onlyDone ? 'まだ確定した試合がありません' : '試合がありません', W / 2, (areaTop0 + areaBottom) / 2);
  }
  list.forEach((m, i) => {
    const top = areaTop + i * rowH + 6, hgt = rowH - 12, cy = top + hgt / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.065)'; ctx.beginPath(); ctx.roundRect(40, top, W - 80, hgt, 18); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(40, top, 9, hgt, [18, 0, 0, 18]); ctx.fill();
    const done = m.status === 'confirmed' && m.home_score != null;
    const w = done ? winnerSide(m) : null;
    const hi = sideInfo(m, 'home', cat, cache), ai = sideInfo(m, 'away', cat, cache);
    const hName = hi.placeholder ? hi.text : hi.team.short_name || hi.team.name;
    const aName = ai.placeholder ? ai.text : ai.team.short_name || ai.team.name;
    const lg = Math.min(hgt * 0.62, 74);
    if (o.showTeamLogo) { crestAt(ctx, imgs[i * 2], hi.team, 70 + lg / 2 + 10, cy, lg, u); crestAt(ctx, imgs[i * 2 + 1], ai.team, W - 70 - lg / 2 - 10, cy, lg, u); }
    const scoreW = 214, mid = W / 2;
    const nameMax = mid - scoreW / 2 - 24 - (o.showTeamLogo ? 70 + lg + 30 : 80);
    const fs = Math.min(40, hgt * 0.34);
    const dim = 'rgba(255,255,255,0.55)';
    drawName(ctx, hName, mid - scoreW / 2 - 18, cy, nameMax, fs, 'right', w === 'away' ? dim : '#ffffff', u);
    drawName(ctx, aName, mid + scoreW / 2 + 18, cy, nameMax, fs, 'left', w === 'home' ? dim : '#ffffff', u);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(mid - scoreW / 2, top + 10, scoreW, hgt - 20, 14); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (done) {
      const pk = m.home_pk != null;
      const sy = pk ? cy - hgt * 0.1 : cy;
      const sz = Math.min(64, hgt * 0.52);
      ctx.font = `900 ${sz}px ${FONT}`;
      ctx.fillStyle = w === 'away' ? dim : '#ffffff'; ctx.fillText(String(m.home_score), mid - 56, sy);
      ctx.fillStyle = w === 'home' ? dim : '#ffffff'; ctx.fillText(String(m.away_score), mid + 56, sy);
      ctx.fillStyle = accent; ctx.font = `900 ${sz * 0.5}px ${FONT}`; ctx.fillText('-', mid, sy);
      if (pk) { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = `800 ${Math.min(22, hgt * 0.2)}px ${FONT}`; ctx.fillText(`PK ${m.home_pk}-${m.away_pk}`, mid, cy + hgt * 0.29); }
    } else {
      ctx.fillStyle = '#ffffff'; ctx.font = `900 ${Math.min(34, hgt * 0.3)}px ${FONT}`;
      ctx.fillText(`${Math.floor(m.start_min / 60)}:${String(m.start_min % 60).padStart(2, '0')}`, mid, cy - hgt * 0.11);
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `700 ${Math.min(20, hgt * 0.18)}px ${FONT}`; ctx.fillText(courtName(cat.config, m.court), mid, cy + hgt * 0.2);
    }
  });
  if (pages > 1) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.font = `800 24px ${FONT}`; ctx.fillText(`${page + 1} / ${pages}`, W - 44, areaTop0 - 2); }
  // 下部：協賛（白い帯）か、大会名
  if (sponsors.length) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, H - footH, W, footH);
    const ims = (await Promise.all(sponsors.slice(0, 6).map((sp) => loadImg(sp.img)))).filter(Boolean);
    const slot = (W - 80) / Math.max(1, ims.length);
    ims.forEach((im, k) => {
      const mw = slot - 30, mh = footH - 44, r = Math.min(mw / im.width, mh / im.height);
      ctx.drawImage(im, 40 + k * slot + (slot - im.width * r) / 2, H - footH + (footH - im.height * r) / 2, im.width * r, im.height * r);
    });
  } else {
    ctx.fillStyle = accent; ctx.fillRect(0, H - footH, W, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 24px ${FONT}`;
    fillCenter(ctx, o.footer || '', W / 2, H - footH / 2 + 3);
  }
  return { count: all.length, pages };
}

// ======================================================================
// 試合結果の速報（Instagram 投稿 4:5）：紺と金のスタジアム風。1試合ずつ、組・コート・時刻の札と、
// 左右にチーム（ロゴと名前）、まん中に大きなスコア。勝ったチームの側に金色の矢印、勝った側の点を金色に
// ======================================================================
const FLASH_THEMES = {
  navy: { label: '紺 × 金', top: '#0c1a33', mid: '#0a1428', bot: '#050a14', card: ['#15254a', '#0d1830'], glow: '120,160,255' },
  black: { label: '黒 × 金', top: '#15130e', mid: '#0b0a08', bot: '#030303', card: ['#24211a', '#14120e'], glow: '255,220,150' },
  green: { label: '深緑 × 金', top: '#0b2418', mid: '#07170f', bot: '#030a06', card: ['#143523', '#0b2015'], glow: '170,255,200' },
};
const GOLD = ['#fff2c4', '#f3cf6b', '#c99634', '#f6dc8c'];
function goldFill(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, GOLD[0]); g.addColorStop(0.35, GOLD[1]); g.addColorStop(0.7, GOLD[2]); g.addColorStop(1, GOLD[3]);
  return g;
}
// 字間をあけて中央に描く（ブラウザの letterSpacing に頼らない）
function spacedCenter(ctx, text, cx, y, gap) {
  const chars = [...text]; const ws = chars.map((c) => ctx.measureText(c).width);
  const total = ws.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  let x = cx - total / 2; ctx.textAlign = 'left';
  chars.forEach((c, i) => { ctx.fillText(c, x, y); x += ws[i] + gap; });
  return total;
}
function fitSpaced(ctx, text, maxW, size, gapRate, weight, min) {
  let fs = size;
  for (; fs > min; fs -= 1) { ctx.font = `${weight} ${fs}px ${FONT}`; const w = [...text].reduce((a, c) => a + ctx.measureText(c).width, 0) + fs * gapRate * ([...text].length - 1); if (w <= maxW) break; }
  ctx.font = `${weight} ${fs}px ${FONT}`; return fs;
}
// 角を斜めに切った四角（左上と右下を切る）
function chamfer(ctx, x, y, w, h2, c) {
  ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h2 - c); ctx.lineTo(x + w - c, y + h2); ctx.lineTo(x, y + h2); ctx.lineTo(x, y + c); ctx.closePath();
}
function para(ctx, x, y, w, h2, k) { ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w, y + h2); ctx.lineTo(x, y + h2); ctx.closePath(); }

function bgFlash(ctx, W, H, th, photo) {
  if (photo) {
    const k = Math.max(W / photo.width, H / photo.height);
    ctx.drawImage(photo, (W - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k);
    const v = ctx.createLinearGradient(0, 0, 0, H);
    v.addColorStop(0, hexA(th.top, 0.93)); v.addColorStop(0.45, hexA(th.mid, 0.82)); v.addColorStop(1, hexA(th.bot, 0.9));
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, th.top); g.addColorStop(0.5, th.mid); g.addColorStop(1, th.bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // スタンドの観客席（ぼかした光の点）と照明
    const r = seeded(41);
    ctx.save();
    for (let i = 0; i < 1400; i++) {
      const y = H * (0.36 + r() * 0.3), x = r() * W;
      ctx.fillStyle = `rgba(${th.glow},${0.03 + r() * 0.09})`; ctx.fillRect(x, y, 2 + r() * 3, 2 + r() * 3);
    }
    for (const [x, y, rad, a] of [[-W * 0.05, H * 0.36, W * 0.55, 0.3], [W * 1.05, H * 0.36, W * 0.55, 0.3], [W * 0.5, H * 0.58, W * 0.7, 0.1]]) {
      const l = ctx.createRadialGradient(x, y, 0, x, y, rad); l.addColorStop(0, `rgba(${th.glow},${a})`); l.addColorStop(1, `rgba(${th.glow},0)`);
      ctx.fillStyle = l; ctx.fillRect(0, 0, W, H);
    }
    // 下の方：芝（しま模様）とゴール前のライン
    const gy = H * 0.66;
    const gg = ctx.createLinearGradient(0, gy, 0, H); gg.addColorStop(0, 'rgba(20,60,36,0)'); gg.addColorStop(0.25, 'rgba(22,70,40,0.55)'); gg.addColorStop(1, 'rgba(10,36,20,0.85)');
    ctx.fillStyle = gg; ctx.fillRect(0, gy, W, H - gy);
    let y = gy, k = 0;
    while (y < H) { const hh = 10 + ((y - gy) / (H - gy)) * 70; if (k % 2) { ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(0, y, W, hh); } y += hh; k++; }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, H * 0.83); ctx.lineTo(W, H * 0.83); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W * 0.5, H * 0.83); ctx.lineTo(W * 0.5, H); ctx.stroke();
    ctx.restore();
  }
  // 斜めの細い線（左上・右上）
  ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 2;
  for (const [x0, y0, x1, y1] of [[0, H * 0.3, W * 0.3, 0], [0, H * 0.22, W * 0.22, 0], [W, H * 0.3, W * 0.7, 0], [W, H * 0.22, W * 0.78, 0], [W * 0.8, 0, W, H * 0.12]]) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  ctx.restore();
  // まわりを少し暗く・粒
  const v = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.4, W / 2, H * 0.5, Math.hypot(W, H) * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = grainPattern(ctx); ctx.fillRect(0, 0, W, H);
  // 上下の金色の細い線
  const gl = ctx.createLinearGradient(0, 0, W, 0); gl.addColorStop(0, 'rgba(201,150,52,0.2)'); gl.addColorStop(0.5, GOLD[1]); gl.addColorStop(1, 'rgba(201,150,52,0.2)');
  ctx.fillStyle = gl; ctx.fillRect(0, 0, W, 6);
}

// 見出しの左右に伸びる、先が細くなる金の線
function goldWings(ctx, cx, y, gapHalf, len, thick) {
  for (const dir of [-1, 1]) {
    for (const [dy, l, a] of [[-thick * 1.6, len, 1], [thick * 1.6, len * 0.72, 0.8]]) {
      const x0 = cx + dir * gapHalf, x1 = x0 + dir * l;
      const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, hexA('#f3cf6b', a)); g.addColorStop(1, 'rgba(243,207,107,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, y + dy - thick / 2); ctx.lineTo(x1, y + dy); ctx.lineTo(x0, y + dy + thick / 2); ctx.closePath(); ctx.fill();
    }
  }
}

// チーム名：なるべく1行（少し小さくしてでも）。それでも入らないときだけ2行
function flashName(ctx, text, x, cy, maxW, fs, align) {
  ctx.textAlign = align; ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle';
  const one = fitFont(ctx, text, maxW, fs, 900, 10);
  if (one >= fs * 0.6 || [...text].length < 6) { ctx.font = `900 ${one}px ${FONT}`; ctx.fillText(text, x, cy); return; }
  const chars = [...text]; const cut = Math.ceil(chars.length / 2);
  const l1 = chars.slice(0, cut).join(''), l2 = chars.slice(cut).join('');
  const s2 = Math.min(fitFont(ctx, l1, maxW, fs * 0.8, 900, 9), fitFont(ctx, l2, maxW, fs * 0.8, 900, 9));
  ctx.font = `900 ${s2}px ${FONT}`; ctx.fillText(l1, x, cy - s2 * 0.56); ctx.fillText(l2, x, cy + s2 * 0.6);
}

export async function drawMatchFlash(canvas, t, cat, o, page = 0) {
  const W = 1080, H = 1350, u = 1;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const th = FLASH_THEMES[o.theme] || FLASH_THEMES.navy;
  const all = matchesOf(cat, o);
  const per = o.perPage === 'all' ? Math.max(1, all.length) : Math.max(3, Math.min(8, Number(o.perPage) || 4));
  const pages = Math.max(1, Math.ceil(all.length / per));
  const list = all.slice(page * per, page * per + per);
  const photo = o.photoUrl ? await loadImg(o.photoUrl) : null;
  bgFlash(ctx, W, H, th, photo);
  ctx.textBaseline = 'alphabetic';
  const sponsors = (t.sponsors || []).filter((sp) => sp.img);
  // 下：帯（または協賛）と、いちばん下の小さな1行
  const footH = sponsors.length ? 150 : 130;
  const areaBottom = H - footH - 14;
  // 見出し：試合が多いときは小さくまとめ、試合のカードに場所を回す
  const n = Math.max(list.length, 1);
  const tLogo = o.showLogo && t.logo ? await loadImg(t.logo) : null;
  const full = { logo: 118, title: 62, sub: 30, big: 150, rib: 66, line: 24 };
  const compact = { logo: 74, title: 44, sub: 24, big: 104, rib: 54, line: 0 };
  const headH = (z) => 34 + (tLogo ? z.logo + 14 : 0) + z.title + 18 + z.sub + 22 + z.big * 0.86 + 26 + z.rib + (z.line ? 18 + z.line : 0) + 34;
  const z = (areaBottom - headH(full)) / n >= 150 ? full : compact;
  const cx = W / 2;
  let y = 34;
  if (tLogo) {
    const k = Math.min(z.logo / tLogo.width, z.logo / tLogo.height);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 16;
    ctx.drawImage(tLogo, cx - (tLogo.width * k) / 2, y + (z.logo - tLogo.height * k) / 2, tLogo.width * k, tLogo.height * k); ctx.restore();
    y += z.logo + 14;
  }
  // 大会名（金）と、左右の金の線
  const ts = fitFont(ctx, o.title, W - 340, z.title, 900, 26);
  y += ts;
  ctx.font = `900 ${ts}px ${FONT}`; ctx.textAlign = 'center';
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12; ctx.fillStyle = goldFill(ctx, y - ts, y); ctx.fillText(o.title, cx, y); ctx.restore();
  goldWings(ctx, cx, y - ts * 0.36, ctx.measureText(o.title).width / 2 + 26, 150, 5);
  y += 18;
  // カテゴリ・範囲（字間をあけた白）
  const sub = [o.big, o.scopeText].filter(Boolean).join('　');
  if (sub) {
    const ss = fitSpaced(ctx, sub, W - 160, z.sub, 0.3, 700, 14);
    y += ss; ctx.fillStyle = 'rgba(255,255,255,0.92)'; spacedCenter(ctx, sub, cx, y, ss * 0.3);
  }
  y += 22;
  // 大きな見出し（白から金のグラデーション、斜体、影）
  const head = o.headline || 'MATCH RESULTS';
  const bs = fitFont(ctx, head, W - 110, z.big, 900, 40);
  y += bs * 0.86;
  ctx.save(); ctx.translate(cx, y); ctx.transform(1, 0, -0.18, 1, 0, 0);
  ctx.font = `900 ${bs}px ${FONT}`; ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#000'; ctx.fillText(head, 0, 0);
  ctx.shadowColor = 'transparent';
  const hg = ctx.createLinearGradient(0, -bs * 0.8, 0, 0); hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.55, '#fdf3d6'); hg.addColorStop(0.7, '#e9c060'); hg.addColorStop(1, '#fff1c4');
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(201,150,52,0.9)'; ctx.strokeText(head, 0, 0);
  ctx.fillStyle = hg; ctx.fillText(head, 0, 0);
  ctx.restore();
  y += 26;
  // リボン「試合結果速報」と赤い札
  const rib = o.ribbon || '試合結果速報';
  const rs = fitFont(ctx, rib, 420, z.rib * 0.62, 900, 18);
  ctx.font = `900 ${rs}px ${FONT}`;
  const rw = ctx.measureText(rib).width + rs * 2.2, rh = z.rib;
  const rx = cx - rw / 2;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14;
  ctx.beginPath(); ctx.moveTo(rx - 22, y); ctx.lineTo(rx + rw + 22, y); ctx.lineTo(rx + rw, y + rh); ctx.lineTo(rx, y + rh); ctx.closePath();
  ctx.fillStyle = goldFill(ctx, y, y + rh); ctx.fill(); ctx.restore();
  // リボンから左右へ伸びる金の線
  const wing = ctx.createLinearGradient(0, 0, rx - 22, 0); wing.addColorStop(0, 'rgba(243,207,107,0)'); wing.addColorStop(1, 'rgba(243,207,107,0.9)');
  ctx.fillStyle = wing; ctx.fillRect(40, y + rh * 0.48, rx - 22 - 40, 3);
  const wing2 = ctx.createLinearGradient(rx + rw + 22, 0, W - 40, 0); wing2.addColorStop(0, 'rgba(243,207,107,0.9)'); wing2.addColorStop(1, 'rgba(243,207,107,0)');
  ctx.fillStyle = wing2; ctx.fillRect(rx + rw + 22, y + rh * 0.48, W - 40 - (rx + rw + 22), 3);
  ctx.fillStyle = '#0b1428'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(rib, cx, y + rh / 2 + 2);
  const allDone = all.length && all.every((m) => m.status === 'confirmed');
  const tag = allDone ? 'FULL TIME' : 'FLASH / REPORT';
  ctx.font = `italic 900 ${Math.round(rh * 0.3)}px ${FONT}`;
  const tw = ctx.measureText(tag).width + 26, tx2 = rx + rw - tw * 0.35, ty2 = y - rh * 0.24, thh = rh * 0.46;
  para(ctx, tx2, ty2, tw, thh, 8); ctx.fillStyle = '#d7263d'; ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillText(tag, tx2 + tw / 2 + 4, ty2 + thh / 2 + 1);
  y += rh;
  ctx.textBaseline = 'alphabetic';
  if (z.line) {
    const line = [o.dateText, t.venue].filter(Boolean).join(' ・ ') + (o.dateText || t.venue ? '  •  ' : '') + 'OFFICIAL RESULTS';
    const ls = fitSpaced(ctx, line, W - 140, z.line, 0.08, 700, 14);
    y += 18 + ls; ctx.fillStyle = 'rgba(225,230,240,0.78)'; spacedCenter(ctx, line, cx, y, ls * 0.08);
  }
  // 試合のカード
  const areaTop = y + 30;
  const slotH = Math.min(178, (areaBottom - areaTop) / n);
  const top0 = areaTop + Math.max(0, ((areaBottom - areaTop) - slotH * list.length) * 0.3);
  const tm = teamMap(cat); const cache = { teams: tm, codes: codeMap(cat) };
  const imgs = await Promise.all(list.flatMap((m) => [m.home_team_id, m.away_team_id]).map((id) => (o.showTeamLogo && tm[id] ? loadImg(tm[id].logo) : null)));
  if (!list.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 34px ${FONT}`;
    fillCenter(ctx, o.onlyDone ? 'まだ確定した試合がありません' : '試合がありません', W / 2, (areaTop + areaBottom) / 2);
  }
  const X0 = 48, CW = W - 96;
  list.forEach((m, i) => {
    const sTop = top0 + i * slotH;
    const tabH = Math.max(28, Math.min(40, slotH * 0.22));
    const cardTop = sTop + tabH - 2, cardH = Math.max(52, slotH - tabH - Math.min(18, slotH * 0.1));
    const cy = cardTop + cardH / 2;
    // 札：試合の名前（金）＋ コート｜時刻
    const g0 = !/^[KR]:/.test(o.scope || '') ? '' : String(m.group_label || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lab = (g0 ? String(m.label || '').replace(new RegExp(`^${g0}(組)?\\s*`), '') : String(m.label || '')).trim() || String(m.label || '');
    const info = `${courtName(cat.config, m.court)}  |  ${toHHMM(m.start_min)} KO`;
    const tfs = Math.round(tabH * 0.52);
    ctx.font = `900 ${tfs}px ${FONT}`;
    const lw = Math.min(260, ctx.measureText(lab).width + tfs * 1.2);
    ctx.font = `800 ${tfs}px ${FONT}`;
    const iw = ctx.measureText(info).width + tfs * 1.6;
    para(ctx, X0 + 10, sTop, lw + iw, tabH, 0); ctx.fillStyle = 'rgba(6,12,24,0.92)'; ctx.fill();
    ctx.strokeStyle = 'rgba(243,207,107,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = goldFill(ctx, sTop, sTop + tabH); ctx.fillRect(X0 + 10, sTop, lw, tabH);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillStyle = '#0b1428'; const lfs = fitFont(ctx, lab, lw - 14, tfs, 900, 10); ctx.font = `900 ${lfs}px ${FONT}`; ctx.fillText(lab, X0 + 10 + lw / 2, sTop + tabH / 2 + 1);
    ctx.fillStyle = '#ffffff'; ctx.font = `800 ${tfs}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText(info, X0 + 10 + lw + tfs * 0.8, sTop + tabH / 2 + 1);
    // カード
    const ch = Math.min(26, cardH * 0.22);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    chamfer(ctx, X0, cardTop, CW, cardH, ch);
    const cg = ctx.createLinearGradient(0, cardTop, 0, cardTop + cardH); cg.addColorStop(0, th.card[0]); cg.addColorStop(1, th.card[1]);
    ctx.fillStyle = cg; ctx.fill(); ctx.restore();
    chamfer(ctx, X0, cardTop, CW, cardH, ch); ctx.strokeStyle = 'rgba(243,207,107,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    // 左右の端の金の縁
    ctx.fillStyle = goldFill(ctx, cardTop, cardTop + cardH);
    ctx.beginPath(); ctx.moveTo(X0, cardTop + ch); ctx.lineTo(X0 + 8, cardTop + ch - 8); ctx.lineTo(X0 + 8, cardTop + cardH); ctx.lineTo(X0, cardTop + cardH); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(X0 + CW - 8, cardTop); ctx.lineTo(X0 + CW, cardTop); ctx.lineTo(X0 + CW, cardTop + cardH - ch); ctx.lineTo(X0 + CW - 8, cardTop + cardH - ch + 8); ctx.closePath(); ctx.fill();
    // まん中のスコアの面
    const sw = 224, sx = cx - sw / 2;
    para(ctx, sx, cardTop + 6, sw, cardH - 12, 14); ctx.fillStyle = 'rgba(4,8,16,0.72)'; ctx.fill();
    ctx.strokeStyle = 'rgba(243,207,107,0.3)'; ctx.lineWidth = 1.2; ctx.stroke();
    const done = m.status === 'confirmed' && m.home_score != null;
    const w = done ? winnerSide(m) : null;
    const hi = sideInfo(m, 'home', cat, cache), ai = sideInfo(m, 'away', cat, cache);
    const hName = hi.placeholder ? hi.text : hi.team.short_name || hi.team.name;
    const aName = ai.placeholder ? ai.text : ai.team.short_name || ai.team.name;
    const lg = Math.min(cardH * 0.7, 80);
    const pad = 26;
    if (o.showTeamLogo) {
      crestAt(ctx, imgs[i * 2], hi.team, X0 + pad + lg / 2, cy, lg, u);
      crestAt(ctx, imgs[i * 2 + 1], ai.team, X0 + CW - pad - lg / 2, cy, lg, u);
    }
    const arrowW = 26;
    const nameL = X0 + pad + (o.showTeamLogo ? lg + 16 : 0);
    const nameMax = sx - arrowW - 10 - nameL;
    const fs = Math.min(38, cardH * 0.32);
    flashName(ctx, hName, nameL, cy, nameMax, fs, 'left');
    flashName(ctx, aName, X0 + CW - pad - (o.showTeamLogo ? lg + 16 : 0), cy, nameMax, fs, 'right');
    // 勝った側の金の矢印
    const chev = (x, dir) => {
      const a = Math.min(16, cardH * 0.14);
      ctx.fillStyle = GOLD[1]; ctx.beginPath();
      ctx.moveTo(x - dir * a * 0.5, cy - a); ctx.lineTo(x + dir * a * 0.6, cy); ctx.lineTo(x - dir * a * 0.5, cy + a);
      ctx.lineTo(x - dir * a * 0.5 + dir * a * 0.5, cy + a); ctx.lineTo(x + dir * a * 0.6 + dir * a * 0.5, cy); ctx.lineTo(x - dir * a * 0.5 + dir * a * 0.5, cy - a); ctx.closePath(); ctx.fill();
    };
    if (w === 'home') chev(sx - 4, 1);
    if (w === 'away') chev(sx + sw + 16, -1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (done) {
      const pk = m.home_pk != null;
      const sz = Math.min(92, cardH * 0.66);
      const base = cy + sz * 0.34 - (pk ? cardH * 0.08 : 0);
      ctx.font = `900 ${sz}px ${FONT}`;
      const num = (v, x, win) => { ctx.fillStyle = win ? goldFill(ctx, base - sz * 0.75, base) : '#ffffff'; ctx.fillText(String(v), x, base); };
      num(m.home_score, cx - 64, w === 'home'); num(m.away_score, cx + 64, w === 'away');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - sz * 0.17, base - sz * 0.36, sz * 0.34, Math.max(5, sz * 0.09));
      ctx.fillStyle = GOLD[1]; ctx.font = `800 ${Math.max(11, sz * 0.2)}px ${FONT}`;
      ctx.fillText(pk ? `PK ${m.home_pk}-${m.away_pk}` : 'FT', cx, pk ? cardTop + cardH - 12 : base + sz * 0.02);
    } else {
      const sz = Math.min(52, cardH * 0.4);
      ctx.fillStyle = '#ffffff'; ctx.font = `900 ${sz}px ${FONT}`; ctx.fillText(toHHMM(m.start_min), cx, cy + sz * 0.2);
      ctx.fillStyle = GOLD[1]; ctx.font = `800 ${Math.max(11, sz * 0.36)}px ${FONT}`; ctx.fillText('KICK OFF', cx, cy + sz * 0.2 + sz * 0.62);
    }
  });
  if (pages > 1) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.font = `800 24px ${FONT}`; ctx.fillText(`${page + 1} / ${pages}`, W - 40, 44); }
  // 下の帯（または協賛のロゴ）
  const fy = H - footH;
  if (sponsors.length) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, fy + 6, W, footH - 48);
    ctx.fillStyle = goldFill(ctx, fy, fy + 6); ctx.fillRect(0, fy, W, 6);
    const ims = (await Promise.all(sponsors.slice(0, 6).map((sp) => loadImg(sp.img)))).filter(Boolean);
    const slot = (W - 80) / Math.max(1, ims.length);
    ims.forEach((im, k) => {
      const mw = slot - 30, mh = footH - 48 - 30, r = Math.min(mw / im.width, mh / im.height);
      ctx.drawImage(im, 40 + k * slot + (slot - im.width * r) / 2, fy + 6 + (footH - 48 - im.height * r) / 2, im.width * r, im.height * r);
    });
  } else {
    const by = fy + 8, bh = 70;
    const bg = ctx.createLinearGradient(0, by, 0, by + bh); bg.addColorStop(0, '#16264a'); bg.addColorStop(1, '#0a1428');
    ctx.fillStyle = bg; ctx.fillRect(0, by, W, bh);
    ctx.fillStyle = goldFill(ctx, by, by + 3); ctx.fillRect(0, by, W, 3); ctx.fillRect(0, by + bh - 3, W, 3);
    // 両端の金の斜めのしま
    ctx.save(); ctx.beginPath(); ctx.rect(0, by, W, bh); ctx.clip();
    for (let k = 0; k < 6; k++) {
      ctx.fillStyle = hexA('#f3cf6b', 0.85 - k * 0.12);
      para(ctx, 30 + k * 26, by + 14, 12, bh - 28, 14); ctx.fill();
      para(ctx, W - 56 - k * 26, by + 14, 12, bh - 28, 14); ctx.fill();
    }
    ctx.restore();
    const band = o.band || '';
    if (band) { const bs2 = fitSpaced(ctx, band, W - 440, 34, 0.12, 900, 16); ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; spacedCenter(ctx, band, cx, by + bh / 2 + 2, bs2 * 0.12); }
  }
  ctx.textBaseline = 'middle';
  const foot = `${o.title}  •  OFFICIAL MATCH REPORT`;
  const fs2 = fitSpaced(ctx, foot, W - 120, 20, 0.08, 700, 12);
  ctx.fillStyle = 'rgba(220,226,236,0.7)'; spacedCenter(ctx, foot, cx, H - 22, fs2 * 0.08);
  return { count: all.length, pages };
}

export function drawMatchPoster(canvas, t, cat, o, page = 0) {
  return o.design === 'classic' ? drawMatchPosterClassic(canvas, t, cat, o, page) : drawMatchFlash(canvas, t, cat, o, page);
}

// 試合結果（SNS画像）の画面
export function openMatchPoster(t, categories, catId, opts = {}) {
  const canPhoto = opts.canPhoto !== false;
  const cats = categories.filter((c) => c.matches.length);
  if (!cats.length) { toast('日程がまだありません', true); return; }
  const accKeys = Object.keys(MATCH_ACCENTS);
  const o = { catId: (cats.find((c) => c.id === catId) || cats[0]).id, round: 'all', onlyDone: true, perPage: 'all', showTeamLogo: true, showLogo: !!t.logo, page: 0, design: 'flash', theme: 'navy', headline: 'MATCH RESULTS', ribbon: '試合結果速報', band: 'RESPECT  •  FAIR PLAY  •  ENJOY FOOTBALL' };
  const photos = () => ((t.settings || {}).snsPhotos || {});
  const reset = () => {
    const cat = cats.find((c) => c.id === o.catId);
    const sc = scopesOf(cat);
    if (!sc.find((x) => x.key === o.scope)) {
      // まず確定した試合がある最後の範囲を選ぶ
      const withDone = sc.filter((x) => cat.matches.some((m) => x.filter(m) && m.status === 'confirmed'));
      o.scope = (withDone[withDone.length - 1] || sc[0] || {}).key;
    }
    o.accent = o.accent || accKeys[cats.indexOf(cat) % accKeys.length];
    o.title = t.name; o.big = cat.name;
    o.scopeText = ((sc.find((x) => x.key === o.scope) || {}).label || '').replace(/（トーナメント・\d+試合）$/, '');
    const ms = matchesOf(cat, { ...o, onlyDone: false });
    const days = [...new Set(ms.map((m) => dayOf(cat.config, m.slot)))];
    o.dateText = days.map((d) => dayLabel(cat, d, t, true)).join('・');
    o.footer = [t.venue].filter(Boolean).join('');
    o.photoUrl = photos()[o.catId] ? `/img/a/${photos()[o.catId]}` : null;
    o.page = 0;
    // 速報のデザインは1枚に4試合が見やすい。試合が多いときは何枚かに分ける
    if (!o.perPageTouched) { const n = matchesOf(cat, o).length; o.perPage = o.design === 'classic' || n <= 5 ? 'all' : 4; }
  };
  reset();
  const canvas = h('canvas', { class: 'poster-canvas' });
  const info = h('p', { class: 'muted small', style: { margin: 0 } });
  const body = h('div', { class: 'poster' });
  let total = 1;
  const paint = latestPainter(canvas);
  const redraw = async () => {
    const cat = cats.find((c) => c.id === o.catId);
    const r = await paint((c) => drawMatchPoster(c, t, cat, o, o.page));
    if (!r) return;
    total = r.pages;
    info.textContent = o.perPage === 'all' ? `${r.count}試合を1枚にまとめています` : `${r.count}試合・${r.pages}枚（1枚に${o.perPage}試合まで）`;
    draw(true);
  };
  const sel = (label, key, opts, after) => h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e) => { o[key] = e.target.value; if (after) after(); draw(); redraw(); } },
    opts.map(([v, l]) => h('option', { value: v, selected: String(o[key]) === String(v) }, l))));
  const txt = (label, key) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', value: o[key], oninput: (e) => { o[key] = e.target.value; redraw(); } }));
  const chk = (label, key, after) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o[key], onchange: (e) => { o[key] = e.target.checked; if (after) after(); redraw(); } }), label);
  const pickPhoto = () => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    input.onchange = async () => {
      const file = input.files && input.files[0]; input.remove(); if (!file) return;
      const img = await run(() => resizeBanner(file, 1600, 1600)); if (!img) return;
      const a = await run(() => api('POST', '/api/admin/assets', { owner: t.id, image: img })); if (!a) return;
      const next = { ...photos(), [o.catId]: a.id };
      if (await run(() => api('PATCH', `/api/admin/tournaments/${t.id}`, { settings: { snsPhotos: next } }), '写真を登録しました')) {
        t.settings = { ...(t.settings || {}), snsPhotos: next }; o.photoUrl = `/img/a/${a.id}`; draw(); redraw();
      }
    };
    document.body.append(input); input.click();
  };
  const removePhoto = async () => {
    const next = { ...photos() }; const old = next[o.catId]; delete next[o.catId];
    if (await run(() => api('PATCH', `/api/admin/tournaments/${t.id}`, { settings: { snsPhotos: next } }), '写真を外しました')) {
      if (old) api('DELETE', `/api/admin/assets/${old}`).catch(() => {});
      t.settings = { ...(t.settings || {}), snsPhotos: next }; o.photoUrl = null; draw(); redraw();
    }
  };
  let formEl = null;
  const draw = (pagerOnly) => {
    const cat = cats.find((c) => c.id === o.catId);
    const sc = scopesOf(cat);
    const cur = sc.find((x) => x.key === o.scope);
    const rounds = cur && cur.league ? [...new Set(cat.matches.filter(cur.filter).map((m) => m.round))].sort((a, b) => a - b) : [];
    const pager = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
      h('button', { class: 'btn btn-sm', type: 'button', disabled: o.page <= 0, onclick: () => { o.page--; redraw(); } }, '← 前の1枚'),
      h('strong', null, `${o.page + 1} / ${total}`),
      h('button', { class: 'btn btn-sm', type: 'button', disabled: o.page >= total - 1, onclick: () => { o.page++; redraw(); } }, '次の1枚 →'));
    if (pagerOnly && formEl) { formEl.querySelector('.poster-pager').replaceChildren(pager); return; }
    formEl = h('div', { class: 'poster-form' },
      cats.length > 1 ? sel('カテゴリ', 'catId', cats.map((c) => [c.id, c.name]), () => { o.scope = null; o.accent = null; reset(); }) : null,
      sel('出力の範囲', 'scope', sc.map((x) => [x.key, x.label]), () => { o.round = 'all'; o.page = 0; if (!o.perPageTouched) { const n2 = matchesOf(cat, o).length; o.perPage = o.design === 'classic' || n2 <= 5 ? 'all' : 4; } o.scopeText = ((sc.find((x) => x.key === o.scope) || {}).label || '').replace(/（トーナメント・\d+試合）$/, ''); const ms = matchesOf(cat, { ...o, onlyDone: false }); o.dateText = [...new Set(ms.map((m) => dayOf(cat.config, m.slot)))].map((d) => dayLabel(cat, d, t, true)).join('・'); }),
      rounds.length > 1 ? sel('節', 'round', [['all', 'すべての節'], ...rounds.map((r) => [r, `第${r}節`])], () => { o.page = 0; }) : null,
      chk('確定した試合だけ', 'onlyDone', () => { o.page = 0; }),
      sel('デザイン', 'design', [['flash', '速報（紺と金・Instagram向け）'], ['classic', '以前のデザイン']], () => { o.page = 0; reset(); }),
      sel('1枚の試合数', 'perPage', [['all', 'すべて（1枚に収める）'], ...[3, 4, 5, 6, 7, 8].map((n) => [n, `${n}試合ずつ（複数枚）`])], () => { o.page = 0; o.perPageTouched = true; }),
      o.design === 'classic' ? sel('アクセントの色', 'accent', Object.entries(MATCH_ACCENTS).map(([k, v]) => [k, v[0]]))
        : sel('色', 'theme', Object.entries(FLASH_THEMES).map(([k, v]) => [k, v.label])),
      txt('大会名', 'title'), txt(o.design === 'classic' ? '大きな文字（カテゴリ）' : 'カテゴリ', 'big'), txt('範囲の文字', 'scopeText'), txt('日付', 'dateText'),
      o.design === 'classic' ? null : txt('大きな見出し', 'headline'),
      o.design === 'classic' ? null : txt('帯の文字（見出しの下）', 'ribbon'),
      o.design === 'classic' ? null : txt('下の帯の文字', 'band'),
      !canPhoto ? h('p', { class: 'muted small', style: { margin: 0 } }, o.photoUrl ? `写真：大会の管理者が登録した写真を使います（${cat.name}）` : '写真：大会の管理者が登録すると、上部に表示されます') :
      h('div', { class: 'poster-photo' }, h('span', { class: 'small', style: { fontWeight: 700 } }, `写真（${cat.name}）`),
        h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: pickPhoto }, o.photoUrl ? '写真を変更' : '写真を登録'),
          o.photoUrl ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: removePhoto }, '写真を外す') : null),
        h('small', { class: 'muted' }, '登録した写真は、このカテゴリの画像の上部に表示されます。無い場合はデザインの背景になります。')),
      chk('チームのロゴを入れる', 'showTeamLogo'), chk('大会のロゴを入れる', 'showLogo'),
      h('div', { class: 'poster-pager' }, pager), info);
    mount(body, h('div', { class: 'poster-preview' }, canvas), formEl);
  };
  draw();
  const base = () => {
    const cat = cats.find((c) => c.id === o.catId);
    return `${t.name}_${cat.name}_${o.scopeText}`.replace(/[\\/:*?"<>|\s]+/g, '_');
  };
  modal({
    title: '試合結果（SNS画像）',
    content: body,
    actions: [
      { label: '閉じる', kind: 'btn-ghost' },
      { label: 'すべて保存', kind: '', onClick: async () => {
        const cat = cats.find((c) => c.id === o.catId);
        const list = [];
        for (let pg = 0; pg < total; pg++) { const cv = h('canvas'); await drawMatchPoster(cv, t, cat, o, pg); list.push(cv); }
        await saveImages(list, base());
        return true;
      } },
      { label: 'この1枚を保存', kind: 'btn-primary', onClick: () => { saveImages(canvas, `${base()}${total > 1 ? `_${o.page + 1}` : ''}`); return true; } },
    ],
  });
  redraw();
}


// ======================================================================
// 順位表（SNS画像）：すべての組を1枚に収める。チーム名は折り返さず1行（長い名前は小さく）
// ======================================================================
export async function drawStandingsImage(canvas, t, cat, o = {}) {
  const { w: W, h: H } = SIZES[o.size] || SIZES.square;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const accent = (ACCENTS[o.accent] || ACCENTS.lime)[1];
  const u = W / 1080; const pad = 56 * u; const story = o.size === 'story' || o.size === 'reel'; const reel = o.size === 'reel';
  bgModern(ctx, W, H, accent);
  const tm = teamMap(cat);
  const groups = Object.entries(cat.standings || {}).sort(([a], [b]) => a.localeCompare(b));
  const top = await headModern(ctx, W, u, t, { ...o, title: o.title || t.name, subtitle: o.subtitle || `${cat.name} 順位表` }, accent, story ? 270 * u : 104 * u) - 8 * u;
  const lift = reel ? 400 * u : story ? 210 * u : 0;
  const bottom = H - lift - 100 * u;
  // 列の数：行の高さとチーム名の幅のつり合いが一番良いものを選ぶ（組ごとに角丸のカード）
  const HEAD = 1.35, GAP = 0.45;
  let best = null;
  for (let cols = 1; cols <= Math.min(4, Math.max(1, groups.length)); cols++) {
    const per = Math.ceil(groups.length / cols);
    const units = Math.max(...Array.from({ length: cols }, (_, c) => groups.slice(c * per, c * per + per).reduce((a, [, g]) => a + g.rows.length + HEAD + GAP + 0.5, 0)));
    const rowH = Math.min(66 * u, (bottom - top) / units);
    const colW = (W - pad * 2 - 22 * u * (cols - 1)) / cols;
    const score = Math.min(rowH, colW / 10.5);
    if (!best || score > best.score) best = { cols, per, rowH, colW, score };
  }
  const { cols, per, rowH, colW } = best;
  const fs = Math.max(10 * u, Math.min(30 * u, rowH * 0.48));
  const cs = Math.min(rowH * 0.62, fs * 1.35);
  const logos = {};
  if (o.showTeamLogo !== false) await Promise.all(Object.values(tm).map(async (x) => { logos[x.id] = await loadImg(x.logo); }));
  for (let c = 0; c < cols; c++) {
    let y = top;
    const x = pad + c * (colW + 22 * u);
    for (const [gname, g] of groups.slice(c * per, c * per + per)) {
      const cardH = rowH * (HEAD + g.rows.length + 0.25);
      ctx.fillStyle = '#151515'; rr(ctx, x, y, colW, cardH, 18 * u); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = Math.max(1, 1.2 * u); rr(ctx, x, y, colW, cardH, 18 * u); ctx.stroke();
      const inX = x + fs * 0.7, inW = colW - fs * 1.4;
      const hy = y + rowH * HEAD / 2;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = accent; ctx.font = `900 ${fs * 1.08}px ${FONT}`;
      const gl = /リーグ|トーナメント/.test(gname) ? gname : `${gname}組`;
      ctx.fillText(gl, inX, hy);
      if (!g.complete) { const gw = ctx.measureText(gl).width; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `700 ${fs * 0.58}px ${FONT}`; ctx.fillText('途中経過', inX + gw + fs * 0.5, hy + fs * 0.06); }
      // 列が狭いときは「勝-分-敗」を省いて、チーム名に幅を回す
      const wide = colW > 620 * u;
      const cPts = inX + inW, cGd = cPts - fs * 2.1, cW = cGd - fs * 2.0;
      const nameEnd = wide ? cW - fs * 2.9 : cGd - fs * 1.7;
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = `700 ${fs * 0.56}px ${FONT}`;
      ctx.fillText('勝点', cPts, hy); ctx.fillText('得失', cGd, hy); if (wide) ctx.fillText('勝-分-敗', cW, hy);
      y += rowH * HEAD;
      g.rows.forEach((r, ri) => {
        const cy = y + rowH / 2;
        const mine = o.myTeam && r.teamId === o.myTeam;
        if (mine) { ctx.fillStyle = hexA(accent, 0.22); rr(ctx, x + 4 * u, y + 1, colW - 8 * u, rowH - 2, 10 * u); ctx.fill(); }
        if (ri) { ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = Math.max(1, u); ctx.beginPath(); ctx.moveTo(inX, y); ctx.lineTo(inX + inW, y); ctx.stroke(); }
        // 順位：1位はアクセントの丸
        const bw = fs * 1.25;
        if (r.rank === 1) { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(inX + bw / 2, cy, bw / 2, 0, Math.PI * 2); ctx.fill(); }
        ctx.textAlign = 'center'; ctx.fillStyle = r.rank === 1 ? '#0c0a09' : '#d6d3d1'; ctx.font = `900 ${typeof r.rank === 'number' ? fs * 0.82 : fs * 0.5}px ${FONT}`; ctx.fillText(String(r.rank), inX + bw / 2, cy + fs * 0.04);
        let nx = inX + bw + fs * 0.45;
        const team = tm[r.teamId];
        if (o.showTeamLogo !== false) { crestModern(ctx, team && logos[team.id], team, nx + cs / 2, cy, cs, false); nx += cs + fs * 0.4; }
        nameFit(ctx, team ? team.name : '-', nx, cy, nameEnd - nx, fs, '#f5f5f4', 800, 8 * u);
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = `700 ${fs * 0.7}px ${FONT}`;
        if (wide) ctx.fillText(`${r.w}-${r.d}-${r.l}`, cW, cy + 1);
        ctx.fillText(r.gd > 0 ? `+${r.gd}` : String(r.gd), cGd, cy + 1);
        ctx.fillStyle = '#ffffff'; ctx.font = `900 ${fs}px ${FONT}`; ctx.fillText(String(r.pts), cPts, cy + 1);
        y += rowH;
      });
      y += rowH * (0.25 + GAP);
    }
  }
  footModern(ctx, W, H, u, o, accent, lift);
  return { cols };
}

// 管理画面・大会運営者の［SNS画像］：出力するものを選ぶ
export function openSnsChooser(t, categories, catId, opts = {}) {
  const pick = (fn) => () => { document.querySelector('.modal-back')?.remove(); fn(); };
  modal({
    title: 'SNS画像',
    content: h('div', { class: 'stack' },
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: pick(() => openMatchPoster(t, categories, catId, opts)) }, '試合結果（組ごと・回戦ごと）'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '予選リーグの組ごと、決勝トーナメントの1回戦・準決勝などの回戦ごとに、試合結果の画像を作ります。'),
      h('button', { class: 'btn btn-block', type: 'button', onclick: pick(() => openLogoPoster(t, categories, catId, opts)) }, '参加チームのロゴ（全チーム・組ごと）'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '大会の告知や組み合わせの発表に。全チームのロゴを1枚に、または組ごとに1枚ずつ作ります。背景は写真に差し替えられます。'),
      h('button', { class: 'btn btn-block', type: 'button', onclick: pick(() => openStandingsPoster(t, categories, catId)) }, '予選リーグの順位表'),
      h('button', { class: 'btn btn-block', type: 'button', onclick: pick(() => openBracketPoster(t, categories, catId)) }, 'トーナメント表'),
      h('button', { class: 'btn btn-block', type: 'button', onclick: pick(() => openResultPoster(t, categories, catId, { kind: 'ranking' })) }, '最終結果（順位の一覧）'),
      h('button', { class: 'btn btn-block', type: 'button', onclick: pick(() => openResultPoster(t, categories, catId, { kind: 'teams' })) }, '参加チーム一覧'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '最終順位や参加チームを一覧にした画像（PDFも可）を作ります。')),
    actions: [{ label: '閉じる', kind: 'btn-ghost' }],
  });
}


// 予選リーグの順位表（SNS画像）：すべての組を1枚に。管理画面・大会運営者の［SNS画像］から
export function openStandingsPoster(t, categories, catId) {
  const cats = categories.filter((c) => Object.keys(c.standings || {}).length);
  if (!cats.length) { toast('予選リーグの順位表がありません', true); return; }
  const o = { catId: (cats.find((c) => c.id === catId) || cats[0]).id, size: 'sns', accent: 'lime' };
  const defaults = () => { const cat = cats.find((c) => c.id === o.catId); o.title = t.name; o.subtitle = `${cat.name} 予選リーグ 順位表`; o.footer = [t.venue, t.date].filter(Boolean).join('　'); };
  defaults();
  const canvas = h('canvas', { class: 'poster-canvas' });
  const paint = latestPainter(canvas);
  const body = h('div', { class: 'poster' });
  const redraw = () => { const cat = cats.find((c) => c.id === o.catId); paint((c) => drawStandingsImage(c, t, cat, o)); };
  const sel = (label, key, opts, after) => h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e) => { o[key] = e.target.value; if (after) after(); draw(); redraw(); } },
    opts.map(([v, l]) => h('option', { value: v, selected: o[key] === v }, l))));
  const txt = (label, key) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', value: o[key], oninput: (e) => { o[key] = e.target.value; redraw(); } }));
  const draw = () => mount(body, h('div', { class: 'poster-preview' }, canvas), h('div', { class: 'poster-form' },
    cats.length > 1 ? sel('カテゴリ', 'catId', cats.map((c) => [c.id, c.name]), defaults) : null,
    sel('形', 'size', SNS_SIZE_OPTS),
    sel('アクセントの色', 'accent', Object.entries(ACCENTS).map(([k, v]) => [k, v[0]])),
    txt('タイトル', 'title'), txt('サブタイトル', 'subtitle'), txt('下部の文字', 'footer'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'すべての組が1枚に収まるよう、列の数と文字の大きさを自動で調整します。')));
  draw();
  modal({ title: '予選リーグの順位表（SNS画像）', content: body, actions: [
    { label: '閉じる', kind: 'btn-ghost' },
    { label: '画像を保存', kind: 'btn-primary', onClick: () => { const cat = cats.find((c) => c.id === o.catId); saveImages(canvas, `${t.name}_${cat.name}_予選順位表`); return true; } },
  ] });
  redraw();
}


// ======================================================================
// 参加チームのロゴ（SNS画像）：全チームのロゴを1枚に／組ごとに1枚ずつ
// 背景は大会の管理者が写真に差し替えられる（無いときは、描いたサッカーグラウンド・スタジアムの背景）
// ======================================================================

// 決まった順番の乱数（毎回同じ模様にする）
const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

// 背景：夕方のサッカーグラウンド（空・山・木立ち・芝・ライン）
function bgGround(ctx, W, H) {
  const hz = H * 0.6; // 地平線
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, '#0b2a6f'); sky.addColorStop(0.42, '#2a63b8'); sky.addColorStop(0.78, '#e9a35e'); sky.addColorStop(1, '#f7c27a');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, hz + 2);
  const sun = ctx.createRadialGradient(W * 0.16, hz * 0.97, 0, W * 0.16, hz * 0.97, W * 0.62);
  sun.addColorStop(0, 'rgba(255,240,200,0.95)'); sun.addColorStop(0.12, 'rgba(255,214,140,0.6)'); sun.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = sun; ctx.fillRect(0, 0, W, hz + 2);
  // 雲
  const r = seeded(11);
  for (let i = 0; i < 26; i++) {
    const x = r() * W, y = H * 0.05 + r() * hz * 0.62, w = 90 + r() * 260, hh = 16 + r() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, w / 2);
    const warm = y > hz * 0.45;
    g.addColorStop(0, warm ? 'rgba(255,226,190,0.42)' : 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save(); ctx.translate(x, y); ctx.scale(1, hh / (w / 2)); ctx.translate(-x, -y); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, w / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  // 遠くの山（雪をかぶった山を1つ）
  ctx.fillStyle = '#56607e';
  ctx.beginPath(); ctx.moveTo(W * 0.42, hz); ctx.lineTo(W * 0.66, hz - H * 0.135); ctx.lineTo(W * 0.72, hz - H * 0.142); ctx.lineTo(W * 0.98, hz); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(245,246,250,0.92)';
  ctx.beginPath(); ctx.moveTo(W * 0.61, hz - H * 0.1); ctx.lineTo(W * 0.66, hz - H * 0.135); ctx.lineTo(W * 0.72, hz - H * 0.142); ctx.lineTo(W * 0.775, hz - H * 0.1);
  ctx.lineTo(W * 0.74, hz - H * 0.108); ctx.lineTo(W * 0.7, hz - H * 0.095); ctx.lineTo(W * 0.66, hz - H * 0.106); ctx.closePath(); ctx.fill();
  // 手前の丘
  ctx.fillStyle = '#3b3f52';
  ctx.beginPath(); ctx.moveTo(0, hz); for (let x = 0; x <= W; x += W / 12) ctx.lineTo(x, hz - H * 0.03 - Math.sin(x / W * 5) * H * 0.018); ctx.lineTo(W, hz); ctx.closePath(); ctx.fill();
  // 木立ち（秋の色）
  const tr = seeded(5);
  for (let layer = 0; layer < 3; layer++) {
    ctx.globalAlpha = 0.75 + layer * 0.12;
    for (let i = 0; i < 260; i++) {
      const x = tr() * W, y = hz - tr() * H * 0.022 + layer * 4, rad = 5 + tr() * 11 + layer * 2;
      ctx.fillStyle = ['#6b2614', '#a83f1a', '#cf6a24', '#4e3218', '#7d4f1f', '#36411f', '#e08a34'][Math.floor(tr() * 7)];
      ctx.beginPath(); ctx.ellipse(x, y, rad, rad * 1.25, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // 芝：奥ほど細いしま模様
  const grass = ctx.createLinearGradient(0, hz, 0, H);
  grass.addColorStop(0, '#5f7f2c'); grass.addColorStop(0.35, '#3f7a2a'); grass.addColorStop(1, '#2c5e1d');
  ctx.fillStyle = grass; ctx.fillRect(0, hz, W, H - hz);
  let y = hz, k = 0;
  while (y < H) { const hgt = 6 + Math.pow((y - hz) / (H - hz), 1.6) * 120; if (k % 2) { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(0, y, W, hgt); } y += hgt; k++; }
  // 芝の細かい模様
  const gr = seeded(23);
  ctx.globalAlpha = 0.18;
  for (let i = 0; i < 1600; i++) { const gy = hz + Math.pow(gr(), 0.7) * (H - hz); ctx.fillStyle = gr() < 0.5 ? '#1f4214' : '#9cc456'; ctx.fillRect(gr() * W, gy, 2, 2 + (gy - hz) / (H - hz) * 6); }
  ctx.globalAlpha = 1;
  // ライン：遠近感のあるセンターサークルとタッチライン
  ctx.strokeStyle = 'rgba(255,255,255,0.78)'; ctx.lineCap = 'round';
  ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, hz + H * 0.05); ctx.lineTo(W, hz + H * 0.038); ctx.stroke();
  ctx.lineWidth = 10; ctx.beginPath(); ctx.ellipse(W * 0.78, H * 0.93, W * 0.62, H * 0.16, -0.08, Math.PI * 1.02, Math.PI * 1.62); ctx.stroke();
  // 手前をぼかしたように暗く、上下を少し暗く
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(4,10,30,0.45)'); v.addColorStop(0.22, 'rgba(4,10,30,0.05)'); v.addColorStop(0.75, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  goldStrokes(ctx, W, H, 31, 0.55);
}

// 金色の筆のようなすじ（左上と右下）
function goldStrokes(ctx, W, H, seed, alpha = 0.8) {
  const r = seeded(seed);
  ctx.save(); ctx.globalAlpha = alpha;
  const stroke = (x0, y0, len, wid, ang) => {
    const g = ctx.createLinearGradient(x0, y0, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    g.addColorStop(0, 'rgba(201,152,46,0)'); g.addColorStop(0.3, '#e7c46a'); g.addColorStop(0.7, '#b8862a'); g.addColorStop(1, 'rgba(184,134,42,0)');
    ctx.fillStyle = g; ctx.save(); ctx.translate(x0, y0); ctx.rotate(ang); ctx.beginPath();
    ctx.moveTo(0, 0); for (let i = 0; i <= 10; i++) ctx.lineTo((len * i) / 10, -wid / 2 + (r() - 0.5) * wid * 0.5);
    for (let i = 10; i >= 0; i--) ctx.lineTo((len * i) / 10, wid / 2 + (r() - 0.5) * wid * 0.5);
    ctx.closePath(); ctx.fill(); ctx.restore();
  };
  // 太い筆を数本と細いすじを「／」の向きに重ね、まわりに金色の粒を散らす（左上と右下）
  const ang = -0.82;
  const corner = (x0, x1, y0, y1) => {
    for (let i = 0; i < 16; i++) {
      const wide = i < 5;
      stroke(x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), W * (wide ? 0.34 + r() * 0.2 : 0.2 + r() * 0.3), wide ? 26 + r() * 50 : 3 + r() * 12, ang + (r() - 0.5) * 0.16);
    }
    for (let i = 0; i < 90; i++) {
      const t0 = r(); const sx = x0 + r() * (x1 - x0), sy = y0 + r() * (y1 - y0);
      ctx.fillStyle = r() < 0.5 ? '#e7c46a' : '#b8862a';
      ctx.beginPath(); ctx.arc(sx + Math.cos(ang) * t0 * W * 0.4 + (r() - 0.5) * 50, sy + Math.sin(ang) * t0 * W * 0.4 + (r() - 0.5) * 50, 1 + r() * 4, 0, Math.PI * 2); ctx.fill();
    }
  };
  corner(-W * 0.22, W * 0.02, H * 0.08, H * 0.26);
  corner(W * 0.62, W * 0.9, H * 1.0, H * 1.12);
  ctx.restore();
}

// 背景：夜のスタジアム（暗い地に照明の光とスタンド、金色のすじ）
function bgStadium(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0b0e14'); g.addColorStop(0.55, '#161b24'); g.addColorStop(1, '#07090c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 照明の光
  for (const [x, y, rad, a] of [[W * 0.1, H * 0.6, W * 0.5, 0.22], [W * 0.92, H * 0.62, W * 0.5, 0.22], [W * 0.5, H * 0.74, W * 0.7, 0.18]]) {
    const l = ctx.createRadialGradient(x, y, 0, x, y, rad); l.addColorStop(0, `rgba(220,230,255,${a})`); l.addColorStop(1, 'rgba(220,230,255,0)');
    ctx.fillStyle = l; ctx.fillRect(0, 0, W, H);
  }
  // スタンド（弧）と観客席の光の点
  ctx.save();
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.93, W * 0.75, H * 0.24, 0, Math.PI, Math.PI * 2); ctx.closePath(); ctx.clip();
  const st = ctx.createLinearGradient(0, H * 0.69, 0, H * 0.93); st.addColorStop(0, '#3a414e'); st.addColorStop(1, '#1a1e26');
  ctx.fillStyle = st; ctx.fillRect(0, H * 0.6, W, H * 0.4);
  const r = seeded(17);
  for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.45})`; ctx.fillRect(r() * W, H * 0.69 + r() * H * 0.22, 2, 2); }
  ctx.restore();
  // ピッチ
  ctx.fillStyle = 'rgba(43,58,46,0.6)'; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.95, W * 0.52, H * 0.1, 0, Math.PI, Math.PI * 2); ctx.fill();
  // 照明塔の光
  for (const fx of [W * 0.06, W * 0.3, W * 0.7, W * 0.94]) {
    const fy = H * 0.7 - Math.sin((fx / W) * Math.PI) * H * 0.02;
    const f = ctx.createRadialGradient(fx, fy, 0, fx, fy, 70); f.addColorStop(0, 'rgba(255,255,255,0.9)'); f.addColorStop(0.15, 'rgba(230,240,255,0.45)'); f.addColorStop(1, 'rgba(230,240,255,0)');
    ctx.fillStyle = f; ctx.fillRect(fx - 70, fy - 70, 140, 140);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.935, W * 0.12, H * 0.025, 0, 0, Math.PI * 2); ctx.stroke();
  // 左の網点
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let yy = H * 0.28; yy < H * 0.62; yy += 16) for (let xx = 20; xx < W * 0.32; xx += 16) { const s = 3.2 * (1 - xx / (W * 0.32)); if (s > 0.3) { ctx.beginPath(); ctx.arc(xx, yy, s, 0, Math.PI * 2); ctx.fill(); } }
  // 斜めの面
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath(); ctx.moveTo(W * 0.05, H * 0.36); ctx.lineTo(W * 0.36, H * 0.43); ctx.lineTo(W * 0.05, H * 0.62); ctx.closePath(); ctx.fill();
  goldStrokes(ctx, W, H, 7, 0.9);
}

// ----------------------------------------------------------------------
// デザイン背景（写真が無いとき）：色の地に、斜めの光・大きなピッチのライン・網点・細かい粒
// ----------------------------------------------------------------------
const BG_THEMES = {
  navy: { label: 'ネイビー × 光', top: '#030b1f', mid: '#0a2152', bot: '#020611', glow: '#3aa0ff', accent: '#7fd0ff', beam: '160,210,255' },
  black: { label: 'ブラック × ゴールド', top: '#050505', mid: '#17140d', bot: '#000000', glow: '#c9982e', accent: '#f0c75e', beam: '255,220,150' },
  red: { label: 'レッド', top: '#1a0204', mid: '#6b0a12', bot: '#0d0102', glow: '#ff3b45', accent: '#ff8a8f', beam: '255,170,170' },
  green: { label: 'ピッチ（芝）', top: '#04170b', mid: '#0d4a23', bot: '#020a05', glow: '#3dd97a', accent: '#c8ff3d', beam: '200,255,200', pitch: true },
  classic: { label: '以前の背景（グラウンド・スタジアム）', classic: true },
};
// ストーリー・リールは、上下（リールは右も）が名前やボタンの表示に隠れるので、その分だけ内側に収める
function safeArea(size, u) {
  if (size === 'reel') return { top: 250 * u, bottom: 400 * u, side: 0 };
  if (size === 'story') return { top: 230 * u, bottom: 230 * u, side: 0 };
  return { top: 0, bottom: 0, side: 0 };
}

let grainCache = null;
function grainPattern(ctx) {
  if (!grainCache) {
    const c = document.createElement('canvas'); c.width = c.height = 160;
    const g = c.getContext('2d'); const d = g.createImageData(160, 160); const r = seeded(97);
    for (let i = 0; i < d.data.length; i += 4) { const v = r() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 26; }
    g.putImageData(d, 0, 0); grainCache = c;
  }
  return ctx.createPattern(grainCache, 'repeat');
}

function bgDesign(ctx, W, H, key) {
  const th = BG_THEMES[key] || BG_THEMES.navy;
  const u = W / 1080;
  // 地の色：上から下へ
  const g = ctx.createLinearGradient(0, 0, W * 0.3, H);
  g.addColorStop(0, th.top); g.addColorStop(0.5, th.mid); g.addColorStop(1, th.bot);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 芝のしま（上から見たピッチ）
  if (th.pitch) {
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.2);
    const sw = 120 * u, L = Math.hypot(W, H);
    for (let x = -L, k = 0; x < L; x += sw, k++) if (k % 2) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(x, -L, sw, L * 2); }
    ctx.restore();
  }
  // 大きな光のにじみ（右上）と、反対側の弱いにじみ（左下）
  const glow = (x, y, r, a) => { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, hexA(th.glow, a)); rg.addColorStop(0.45, hexA(th.glow, a * 0.3)); rg.addColorStop(1, hexA(th.glow, 0)); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); };
  glow(W * 0.88, H * 0.08, W * 0.95, 0.42);
  glow(W * 0.05, H * 0.95, W * 0.75, 0.22);
  // 斜めの光の帯（上から差し込む）
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const beams = [[0.62, 0.16, 0.10], [0.80, 0.06, 0.07], [0.43, 0.10, 0.05], [0.97, 0.12, 0.06]];
  for (const [bx, bw, a] of beams) {
    const x0 = W * bx, top = -H * 0.05, len = H * 1.1, wTop = W * 0.015, wBot = W * bw;
    const lg = ctx.createLinearGradient(x0, top, x0 - len * 0.45, top + len);
    lg.addColorStop(0, `rgba(${th.beam},${a})`); lg.addColorStop(0.55, `rgba(${th.beam},${a * 0.35})`); lg.addColorStop(1, `rgba(${th.beam},0)`);
    ctx.fillStyle = lg; ctx.beginPath();
    ctx.moveTo(x0 - wTop, top); ctx.lineTo(x0 + wTop, top);
    ctx.lineTo(x0 - len * 0.45 + wBot, top + len); ctx.lineTo(x0 - len * 0.45 - wBot, top + len); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // 大きなピッチのライン（センターサークル・ハーフウェイライン・ペナルティエリア）を斜めに薄く
  ctx.save(); ctx.translate(W * 0.5, H * 0.56); ctx.rotate(-0.2);
  ctx.strokeStyle = 'rgba(255,255,255,0.075)'; ctx.lineWidth = 4 * u;
  const R = W * 0.36;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 9 * u, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-W * 1.2, 0); ctx.lineTo(W * 1.2, 0); ctx.stroke();
  const by = H * 0.62; // 下のペナルティエリア
  ctx.strokeRect(-W * 0.45, by, W * 0.9, H * 0.5); ctx.strokeRect(-W * 0.2, by + H * 0.2, W * 0.4, H * 0.3);
  ctx.beginPath(); ctx.arc(0, by, W * 0.16, 0, Math.PI, true); ctx.stroke();
  ctx.strokeRect(-W * 0.45, -by - H * 0.5, W * 0.9, H * 0.5);
  ctx.beginPath(); ctx.arc(0, -by, W * 0.16, 0, Math.PI); ctx.stroke();
  ctx.restore();
  // 網点（左上と右下に、角から離れるほど小さく）
  const dots = (cx, cy, rad, step) => {
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    for (let y = cy - rad; y < cy + rad; y += step) for (let x = cx - rad; x < cx + rad; x += step) {
      const d = Math.hypot(x - cx, y - cy) / rad; if (d >= 1) continue;
      const s = step * 0.34 * (1 - d); if (s < 0.4) continue;
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    }
  };
  dots(0, H * 0.2, W * 0.32, 18 * u); dots(W, H * 0.86, W * 0.34, 18 * u);
  // 斜めの細いアクセントのすじ
  ctx.save(); ctx.strokeStyle = hexA(th.accent, 0.55); ctx.lineWidth = 3 * u;
  for (const [x, y, l] of [[-0.02, 0.36, 0.22], [0.02, 0.40, 0.12], [0.86, 0.66, 0.2], [0.9, 0.70, 0.12]]) {
    ctx.beginPath(); ctx.moveTo(W * x, H * y); ctx.lineTo(W * (x + l), H * y - W * l * 0.45); ctx.stroke();
  }
  ctx.restore();
  // 細かい粒（印刷物のような質感）と、まわりを少し暗く
  ctx.fillStyle = grainPattern(ctx); ctx.fillRect(0, 0, W, H);
  const v = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.hypot(W, H) * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  return th;
}

// 写真の背景：画面いっぱいに広げ、文字が読めるように暗くする
function bgPhoto(ctx, W, H, img, dark) {
  const k = Math.max(W / img.width, H / img.height);
  ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, `rgba(0,0,0,${dark + 0.25})`); v.addColorStop(0.35, `rgba(0,0,0,${dark})`); v.addColorStop(1, `rgba(0,0,0,${dark + 0.2})`);
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// ロゴ（無いときはチーム名を白い丸の中に）。影を付けて、どの背景でも浮き出るように
function logoTile(ctx, img, team, cx, cy, size) {
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = size * 0.08; ctx.shadowOffsetY = size * 0.03;
  if (img) {
    if (logoTone(img) === 'dark') { ctx.restore(); drawLogoFit(ctx, img, cx, cy, size, false); return; }
    const k = Math.min(size / img.width, size / img.height);
    ctx.drawImage(img, cx - (img.width * k) / 2, cy - (img.height * k) / 2, img.width * k, img.height * k);
    ctx.restore(); return;
  }
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  const name = team ? team.short_name || team.name : '';
  const chars = [...name]; const lines = chars.length > 6 ? [chars.slice(0, Math.ceil(chars.length / 2)).join(''), chars.slice(Math.ceil(chars.length / 2)).join('')] : [name];
  ctx.fillStyle = '#0c0a09'; ctx.textBaseline = 'middle';
  const fs = Math.min(...lines.map((l) => fitFont(ctx, l, size * 0.74, size * 0.2, 900, 9)));
  ctx.font = `900 ${fs}px ${FONT}`;
  lines.forEach((l, i) => fillCenter(ctx, l, cx, cy + (i - (lines.length - 1) / 2) * fs * 1.12 + fs * 0.04));
}

// ロゴの並べ方：決まった範囲に、いちばん大きく並べられる列の数を選ぶ
function logoGrid(n, aw, ah, nameH) {
  let best = null;
  for (let cols = 1; cols <= 10; cols++) {
    const rows = Math.ceil(n / cols);
    const cell = Math.min(aw / cols, ah / rows / (1 + nameH));
    if (!best || cell > best.cell) best = { cols, rows, cell };
  }
  return best;
}

// 協賛：白いカードに1社ずつ
async function sponsorCards(ctx, W, y, h, sponsors, u = 1) {
  const ims = (await Promise.all(sponsors.slice(0, 6).map((sp) => loadImg(sp.img)))).filter(Boolean);
  if (!ims.length) return false;
  const pad = 34 * u, gap = 22 * u, n = ims.length;
  const cw = Math.min(250 * u, (W - pad * 2 - gap * (n - 1)) / n);
  let x = (W - (cw * n + gap * (n - 1))) / 2;
  for (const im of ims) {
    ctx.fillStyle = '#ffffff'; rr(ctx, x, y, cw, h, 6 * u); ctx.fill();
    const k = Math.min((cw - 20 * u) / im.width, (h - 16 * u) / im.height);
    ctx.drawImage(im, x + (cw - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k);
    x += cw + gap;
  }
  return true;
}

const ymd = (d) => (d ? d.replace(/-/g, '.') : '');
function periodDots(t) {
  if (!t.date) return '';
  if (!t.end_date || t.end_date === t.date) return ymd(t.date);
  return `${ymd(t.date)} – ${t.end_date.slice(0, 4) === t.date.slice(0, 4) ? ymd(t.end_date).slice(5) : ymd(t.end_date)}`;
}
const GROUP_STYLES = { en: (g) => `Group ${g}`, ja: (g) => `${g}組`, jg: (g) => `グループ${g}` };

export async function drawLogoPoster(canvas, t, cat, o, group = null) {
  const { w: W, h: H } = SIZES[o.size] || SIZES.sns;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const u = W / 1080; const square = H <= W; const tall = H / W > 1.5;
  const safe = safeArea(o.size, u);
  const isGroup = o.kind === 'group';
  const bgUrl = isGroup ? o.bgGroup : o.bgAll;
  const photo = bgUrl ? await loadImg(bgUrl) : null;
  let accent = '#ffffff';
  if (photo) bgPhoto(ctx, W, H, photo, isGroup ? 0.42 : 0.12);
  else if ((o.bg || 'navy') === 'classic') { if (isGroup) bgStadium(ctx, W, H); else bgGround(ctx, W, H); }
  else accent = bgDesign(ctx, W, H, o.bg || 'navy').accent;
  const teams = (isGroup ? cat.teams.filter((x) => (x.group_label || '') === group) : [...cat.teams].sort((a, b) => (a.group_label || '').localeCompare(b.group_label || '') || 0));
  const sponsors = o.showSponsors ? (t.sponsors || []).filter((sp) => sp.img) : [];
  const footH = (sponsors.length ? 150 : 70) * u;
  const logo = o.showLogo && t.logo ? await loadImg(t.logo) : null;
  const k0 = square ? 0.8 : 1; // 正方形は上部を少し小さく
  ctx.textBaseline = 'alphabetic';
  let top;
  if (!isGroup) {
    // 全チーム：大会のロゴを上の中央に、その下に大きく題名と日付
    let y = safe.top + (tall ? 40 : 60 * k0) * u;
    if (logo) { const s = 190 * u * k0; const k = Math.min(s * 1.5 / logo.width, s / logo.height); ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 18 * u; ctx.drawImage(logo, (W - logo.width * k) / 2, y, logo.width * k, logo.height * k); ctx.restore(); y += s + 26 * u; }
    else y += 40 * u;
    const ts = fitFont(ctx, o.title, W - 120 * u, (logo ? 74 : 86) * u * k0, 900, 30 * u);
    ctx.font = `900 ${ts}px ${FONT}`; ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 16 * u;
    fillCenter(ctx, o.title, W / 2, y + ts * 0.86); y += ts * 0.86 + 18 * u;
    if (o.sub) { const ss = fitFont(ctx, o.sub, W - 160 * u, 38 * u * k0, 700, 18 * u); ctx.font = `700 ${ss}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.9)'; fillCenter(ctx, o.sub, W / 2, y + ss); y += ss + 16 * u; }
    ctx.shadowBlur = 0;
    // 「PARTICIPATING TEAMS」の小見出し（両側に線）
    y += 18 * u;
    const lab = 'PARTICIPATING TEAMS'; ctx.font = `800 ${22 * u}px ${FONT}`;
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${6 * u}px`;
    const lw = ctx.measureText(lab).width; ctx.fillStyle = accent; fillCenter(ctx, lab, W / 2, y + 16 * u);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.fillRect(W / 2 - lw / 2 - 100 * u, y + 8 * u, 76 * u, 3 * u); ctx.fillRect(W / 2 + lw / 2 + 24 * u, y + 8 * u, 76 * u, 3 * u);
    top = y + 50 * u;
  } else {
    // 組ごと：左に大会のロゴ、右に題名と大きな組の名前
    const k1 = k0 * u; const y0 = safe.top + (tall ? 0 : 0);
    const x0 = (logo ? 330 : 70) * k1 + (logo ? 0 : 0);
    if (logo) { const s = 230 * k1; const k = Math.min(s / logo.width, s / logo.height); ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 20 * u; ctx.drawImage(logo, 50 * u + (s - logo.width * k) / 2, y0 + 120 * k1, logo.width * k, logo.height * k); ctx.restore(); }
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff';
    const ts = fitFont(ctx, o.title, W - x0 - 50 * u, 50 * k1, 900, 22 * u); ctx.font = `900 ${ts}px ${FONT}`; ctx.fillText(o.title, x0, y0 + 180 * k1);
    const label = (GROUP_STYLES[o.groupStyle] || GROUP_STYLES.en)(group);
    const gs = fitFont(ctx, label, W - x0 - 50 * u, 160 * k1, 900, 60 * u); ctx.font = `900 ${gs}px ${FONT}`;
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14 * u; ctx.fillStyle = '#ffffff'; ctx.fillText(label, x0, y0 + 200 * k1 + gs * 0.92); ctx.shadowBlur = 0;
    if (!photo && accent !== '#ffffff') { ctx.fillStyle = accent; ctx.fillRect(x0, y0 + 200 * k1 + gs * 0.92 + gs * 0.22 + 8 * u, 120 * u, 8 * u); }
    if (o.sub) { ctx.fillStyle = 'rgba(255,255,255,0.82)'; const ss = fitFont(ctx, o.sub, W - x0 - 50 * u, 30 * k1, 700, 16 * u); ctx.font = `700 ${ss}px ${FONT}`; ctx.fillText(o.sub, x0, y0 + 200 * k1 + gs * 0.92 + gs * 0.22 + 40 * u + ss * 0.6); }
    top = y0 + 470 * k1;
  }
  // ロゴを並べる
  const bottom = H - safe.bottom - footH - (sponsors.length ? 40 : 30) * u;
  const nameH = o.showNames ? 0.24 : 0.1;
  const imgs = await Promise.all(teams.map((x) => loadImg(x.logo)));
  if (!teams.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `700 ${34 * u}px ${FONT}`; fillCenter(ctx, 'チームがいません', W / 2, (top + bottom) / 2);
  } else {
    const aw = W - 80 * u, ah = bottom - top;
    const gridN = isGroup && teams.length <= 4 ? Math.max(teams.length, 2) : teams.length;
    const { cols, cell } = logoGrid(gridN, aw, ah, nameH);
    const rows = Math.ceil(teams.length / cols);
    const rowH = cell * (1 + nameH);
    const y0 = top + (ah - rowH * rows) / 2;
    const size = cell * (isGroup ? 0.84 : 0.86);
    teams.forEach((team, i) => {
      const row = Math.floor(i / cols), inRow = Math.min(cols, teams.length - row * cols), col = i % cols;
      const cx = W / 2 + (col - (inRow - 1) / 2) * cell;
      const cy = y0 + row * rowH + cell / 2;
      if (!photo) { // ロゴの後ろにやわらかい光
        const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.62); rg.addColorStop(0, 'rgba(255,255,255,0.16)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rg; ctx.fillRect(cx - size, cy - size, size * 2, size * 2);
      }
      logoTile(ctx, imgs[i], team, cx, cy, size);
      if (o.showNames) {
        ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8 * u;
        const name = team.short_name || team.name; const fs = fitFont(ctx, name, cell * 0.96, Math.min(30 * u, cell * 0.15), 800, 10 * u);
        ctx.font = `800 ${fs}px ${FONT}`; fillCenter(ctx, name, cx, cy + size / 2 + fs * 1.2); ctx.shadowBlur = 0;
      }
    });
  }
  // 下部：協賛（白いカード）か、会場など
  const fy = H - safe.bottom;
  if (!(sponsors.length && await sponsorCards(ctx, W, fy - footH - 4 * u, 82 * u, sponsors, u)) && o.footer) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `700 ${26 * u}px ${FONT}`; ctx.textBaseline = 'middle'; fillCenter(ctx, o.footer, W / 2, fy - footH / 2);
  }
  return { teams: teams.length };
}

// 参加チームのロゴ（SNS画像）の画面
export function openLogoPoster(t, categories, catId, opts = {}) {
  const canPhoto = opts.canPhoto !== false;
  const cats = categories.filter((c) => c.teams.length);
  if (!cats.length) { toast('チームがまだ登録されていません', true); return; }
  const bgs = () => ((t.settings || {}).snsBg || {});
  const groupsOf = (cat) => [...new Set(cat.teams.map((x) => x.group_label).filter(Boolean))].sort();
  const o = { catId: (cats.find((c) => c.id === catId) || cats[0]).id, kind: 'all', group: null, groupStyle: 'en', showLogo: true, showNames: false, showSponsors: true, size: 'sns', bg: 'navy' };
  const reset = () => {
    const cat = cats.find((c) => c.id === o.catId);
    o.title = t.name; o.sub = `${cat.name}　${periodDots(t)}`.trim(); o.footer = t.venue || '';
    const gs = groupsOf(cat); if (!gs.includes(o.group)) o.group = gs[0] || null;
    if (o.kind === 'group' && !gs.length) o.kind = 'all';
    // ロゴが無いチームが多いときは、名前も入れる
    o.showNames = cat.teams.filter((x) => !x.logo).length > cat.teams.length / 3;
    o.bgAll = bgs().all ? `/img/a/${bgs().all}` : null; o.bgGroup = bgs().group ? `/img/a/${bgs().group}` : null;
  };
  reset();
  const canvas = h('canvas', { class: 'poster-canvas' });
  const paint = latestPainter(canvas);
  const body = h('div', { class: 'poster' });
  const redraw = () => { const cat = cats.find((c) => c.id === o.catId); return paint((c) => drawLogoPoster(c, t, cat, o, o.group)); };
  const sel = (label, key, list, after) => h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e) => { o[key] = e.target.value; if (after) after(); draw(); redraw(); } },
    list.map(([v, l, dis]) => h('option', { value: v, selected: String(o[key]) === String(v), disabled: !!dis }, l))));
  const txt = (label, key) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', value: o[key] || '', oninput: (e) => { o[key] = e.target.value; redraw(); } }));
  const chk = (label, key) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!o[key], onchange: (e) => { o[key] = e.target.checked; redraw(); } }), label);
  const slot = () => (o.kind === 'group' ? 'group' : 'all');
  const saveBg = async (id) => {
    const next = { ...bgs() }; const old = next[slot()];
    if (id) next[slot()] = id; else delete next[slot()];
    if (!(await run(() => api('PATCH', `/api/admin/tournaments/${t.id}`, { settings: { snsBg: next } }), id ? '背景を登録しました' : '背景を元に戻しました'))) return;
    if (old && old !== id) api('DELETE', `/api/admin/assets/${old}`).catch(() => {});
    t.settings = { ...(t.settings || {}), snsBg: next };
    o.bgAll = next.all ? `/img/a/${next.all}` : null; o.bgGroup = next.group ? `/img/a/${next.group}` : null;
    draw(); redraw();
  };
  const pickBg = () => {
    const input = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    input.onchange = async () => {
      const file = input.files && input.files[0]; input.remove(); if (!file) return;
      const img = await run(() => resizeBanner(file, 1200, 1500)); if (!img) return;
      const a = await run(() => api('POST', '/api/admin/assets', { owner: t.id, image: img })); if (a) saveBg(a.id);
    };
    document.body.append(input); input.click();
  };
  const draw = () => {
    const cat = cats.find((c) => c.id === o.catId);
    const gs = groupsOf(cat);
    const cur = o.kind === 'group' ? o.bgGroup : o.bgAll;
    mount(body, h('div', { class: 'poster-preview' }, canvas), h('div', { class: 'poster-form' },
      cats.length > 1 ? sel('カテゴリ', 'catId', cats.map((c) => [c.id, c.name]), reset) : null,
      sel('内容', 'kind', [['all', `全チーム（${cat.teams.length}チーム）`], ['group', gs.length ? '組ごと（1組1枚）' : '組ごと（組み分けの後に使えます）', !gs.length]]),
      o.kind === 'group' ? sel('組', 'group', gs.map((g) => [g, `${g}組（${cat.teams.filter((x) => x.group_label === g).length}チーム）`])) : null,
      o.kind === 'group' ? sel('組の表記', 'groupStyle', [['en', `Group ${o.group || 'A'}`], ['ja', `${o.group || 'A'}組`], ['jg', `グループ${o.group || 'A'}`]]) : null,
      sel('形', 'size', SNS_SIZE_OPTS),
      o.size === 'reel' ? h('p', { class: 'muted small', style: { margin: 0 } }, 'リールは下に名前や説明文、右にボタンが重なるので、大事な文字は中央に寄せてあります。動画の表紙（カバー）に使えます。') : null,
      cur ? null : sel('背景のデザイン', 'bg', Object.entries(BG_THEMES).map(([k, v]) => [k, v.label])),
      txt('タイトル', 'title'), txt(o.kind === 'group' ? '組の名前の下の文字' : 'サブタイトル（日付など）', 'sub'),
      chk('チーム名をロゴの下に入れる', 'showNames'), chk('大会のロゴを入れる', 'showLogo'), chk('協賛のロゴを下に入れる', 'showSponsors'),
      !canPhoto ? h('p', { class: 'muted small', style: { margin: 0 } }, cur ? '背景：大会の管理者が登録した写真を使います' : '背景：大会の管理者が写真を登録すると、差し替わります') :
      h('div', { class: 'poster-photo' }, h('span', { class: 'small', style: { fontWeight: 700 } }, `背景（${o.kind === 'group' ? '組ごと' : '全チーム'}）`),
        h('div', { class: 'row', style: { gap: '6px' } },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: pickBg }, cur ? '背景の写真を変更' : '背景を写真に差し替える'),
          cur ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => saveBg(null) }, '元の背景に戻す') : null),
        h('small', { class: 'muted' }, cur ? '写真は文字が読めるよう少し暗くします。元に戻すと、上の「背景のデザイン」から選べます。' : '写真が無いときは「背景のデザイン」で選んだ背景になります。写真は文字が読めるよう少し暗くします。'))));
  };
  draw();
  const base = (g) => `${t.name}_${cats.find((c) => c.id === o.catId).name}_${o.kind === 'group' ? `${g}組` : '参加チーム'}`.replace(/[\\/:*?"<>|\s]+/g, '_');
  modal({
    title: '参加チームのロゴ（SNS画像）',
    content: body,
    actions: [
      { label: '閉じる', kind: 'btn-ghost' },
      { label: 'すべての組を保存', kind: '', onClick: async () => {
        const cat = cats.find((c) => c.id === o.catId); const gs = groupsOf(cat);
        if (!gs.length) { toast('組み分けの後に使えます', true); return true; }
        const list = [];
        for (const g of gs) { const cv = h('canvas'); await drawLogoPoster(cv, t, cat, { ...o, kind: 'group' }, g); list.push(cv); }
        await saveImages(list, `${t.name}_${cat.name}_組ごと`.replace(/[\\/:*?"<>|\s]+/g, '_'));
        return true;
      } },
      { label: 'この1枚を保存', kind: 'btn-primary', onClick: () => { saveImages(canvas, base(o.group)); return true; } },
    ],
  });
  redraw();
}


// ======================================================================
// トーナメント表（SNS画像）：紺の背景に、左にチーム、右へ勝ち上がりの線。チームが多いときは左右から中央の決勝へ
// 試合の結果が入ると、勝ったチームの線を色で示し、点数を添える
// ======================================================================
const BRACKET_THEMES = { navy: ['紺', '#0b1430', '#16224a'], black: ['黒', '#0a0a0a', '#1a1a1a'] };

// トーナメント（上位・中位・下位など）ごとに、木の形にする
function bracketSections(cat) {
  const ko = cat.matches.filter((m) => m.stage === 'knockout' && !isRankLeague(m));
  const secs = [];
  for (const m of ko) {
    const name = m.group_label || '';
    let s = secs.find((x) => x.name === name);
    if (!s) secs.push((s = { name, list: [] }));
    s.list.push(m);
  }
  const topRank = (s) => Math.min(...s.list.map((m) => m.place_w ?? m.place_l ?? Infinity));
  return secs.sort((a, b) => topRank(a) - topRank(b));
}
function bracketTree(sec) {
  const byCode = Object.fromEntries(sec.list.map((m) => [m.code, m]));
  const fed = new Set();
  for (const m of sec.list) for (const r of [m.home_ref, m.away_ref]) if (r && r.t === 'win' && byCode[r.m]) fed.add(r.m);
  const roots = sec.list.filter((m) => !fed.has(m.code)).sort((a, b) => (a.place_w ?? a.place_l ?? 999) - (b.place_w ?? b.place_l ?? 999));
  const build = (m) => ({
    m,
    kids: ['home', 'away'].map((side) => {
      const r = m[`${side}_ref`];
      return r && r.t === 'win' && byCode[r.m] ? build(byCode[r.m]) : { leaf: true, m, side };
    }),
  });
  const [main, ...others] = roots;
  return { root: main ? build(main) : null, others };
}

export async function drawBracketImage(canvas, t, cat, o = {}) {
  const { w: W, h: H } = SIZES[o.size] || SIZES.sns;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const u = W / 1080; const story = o.size === 'story' || o.size === 'reel'; const reel = o.size === 'reel';
  const accent = (ACCENTS[o.accent] || ACCENTS.gold)[1];
  const [, bg1, bg2] = BRACKET_THEMES[o.theme] || BRACKET_THEMES.navy;
  const sec = bracketSections(cat).find((s) => s.name === o.section) || bracketSections(cat)[0];
  // 背景：中央が少し明るい紺
  ctx.fillStyle = bg1; ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.7);
  g.addColorStop(0, bg2); g.addColorStop(1, bg1); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (!sec) { ctx.fillStyle = '#fff'; ctx.font = `700 ${36 * u}px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('トーナメントがありません', W / 2, H / 2); return {}; }
  const { root, others } = bracketTree(sec);
  const cache = { teams: teamMap(cat), codes: codeMap(cat) };
  const strip = (label) => (sec.name ? String(label || '').split(`${sec.name} `).join('') : String(label || ''));
  const wd = new Set(cat.withdrawn_teams || []);

  // 見出し：大会名（大きく中央）と、カテゴリ・トーナメント名の帯
  const pad = 44 * u;
  let y = (story ? 230 : 70) * u;
  const title = o.title || t.name || '';
  const ts = fitFont(ctx, title, W - pad * 2, 64 * u, 900, 26 * u);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#ffffff'; ctx.font = `900 ${ts}px ${FONT}`;
  ctx.fillText(title, W / 2, y + ts * 0.9);
  y += ts * 0.9 + 22 * u;
  const sub = o.subtitle || `${cat.name} ${sec.name || '決勝トーナメント'}`;
  const ss = fitFont(ctx, sub, W - pad * 4, 28 * u, 900, 16 * u);
  ctx.font = `900 ${ss}px ${FONT}`;
  const pw = Math.min(W - pad * 2, measureW(ctx, sub) + 64 * u), ph = ss + 22 * u;
  ctx.fillStyle = accent; rr(ctx, W / 2 - pw / 2, y, pw, ph, ph / 2); ctx.fill();
  ctx.fillStyle = '#0b1430'; ctx.textBaseline = 'middle'; ctx.fillText(sub, W / 2, y + ph / 2 + ss * 0.04);
  y += ph + 24 * u;

  const lift = reel ? 400 * u : story ? 210 * u : 0;
  const footH = 74 * u;
  const bottom = H - lift - footH;
  if (!root) return {};

  // 木の深さ・列・行
  const depth = (n) => (n.leaf ? 0 : 1 + Math.max(...n.kids.map(depth)));
  const leavesOf = (n) => (n.leaf ? [n] : n.kids.flatMap(leavesOf));
  const allLeaves = leavesOf(root);
  const two = o.layout === 'two' || (o.layout !== 'one' && allLeaves.length > 8 && !root.kids.some((k) => k.leaf));
  const D = depth(root);

  // 列の見出し（回戦名と、日付・時刻）
  const headY = y; const headH = 54 * u;
  const bodyTop = headY + headH + 10 * u;
  const roundLabel = (ms) => {
    const m = [...ms].sort((a, b) => a.slot - b.slot || a.start_min - b.start_min)[0];
    const rn = strip(m.label).replace(/\s*\d+$/, '');
    const d = dayOf(cat.config, m.slot);
    const date = dayDate(cat, d, t);
    const md = date ? (() => { const dt = new Date(`${date}T00:00:00`); return `${dt.getMonth() + 1}/${dt.getDate()}`; })() : `${d + 1}日目`;
    return [rn, `${md} ${toHHMM(m.start_min)}〜`];
  };
  const byLevel = {};
  const collect = (n, lv) => { if (n.leaf) return; (byLevel[lv] = byLevel[lv] || []).push(n.m); n.kids.forEach((k) => collect(k, lv - 1)); };
  collect(root, D);

  // チームの枠
  const leafText = (lf) => {
    const info = sideInfo(lf.m, lf.side, cat, cache);
    const ref = lf.m[`${lf.side}_ref`];
    const id = lf.side === 'home' ? lf.m.home_team_id : lf.m.away_team_id;
    const tag = id && wd.has(id) ? '棄権' : ref && ref.t === 'grp' ? `${ref.g}組${ref.r}位` : '';
    return { name: info.placeholder ? (info.tm ? '練習試合' : strip(info.text)) : (info.team && info.team.name) || info.text, ph: !!info.placeholder, tag, id };
  };
  const scoreText = (m) => {
    if (m.status !== 'confirmed' || m.home_score == null) return '';
    if (m.forfeit) return '不戦勝';
    return `${m.home_score}-${m.away_score}${m.home_pk != null ? `（PK${m.home_pk}-${m.away_pk}）` : ''}`;
  };
  const lineW = Math.max(2, 3 * u);

  // 片側（左→右 か 右→左）を描く。返り値は、その木の出口の座標
  const drawSide = (node, levels, x0, x1, top, bot, dir, boxW) => {
    const leaves = leavesOf(node);
    const n = leaves.length;
    const rowH = (bot - top) / n;
    const boxH = Math.min(rowH * 0.78, 62 * u);
    const fs = Math.max(12 * u, Math.min(boxH * 0.46, 28 * u));
    const colW = Math.abs(x1 - x0) / levels;
    const xOf = (lv) => x0 + dir * lv * colW; // 葉は列0（枠の端）
    // チーム名の文字の大きさはそろえる（長い名前だけ、その名前に合わせて小さくする）
    const texts = leaves.map(leafText);
    const fits = texts.map((lt) => fitFont(ctx, lt.name, boxW - (lt.tag ? Math.min(boxW * 0.32, 120 * u) : 0) - 20 * u, fs, 900, 9 * u));
    const common = Math.max(Math.min(...fits), fs * 0.72);
    const lfs = Math.max(12 * u, Math.min(colW * 0.13, 17 * u)); // 試合の情報の文字
    const showInfo = colW >= 74 * u; // 列が狭いときは時刻・コートを省き、点数だけにする
    let li = 0;
    const lay = (nd, lv) => {
      if (nd.leaf) {
        const cy = top + rowH * (li + 0.5); li++;
        // 枠
        const bx = dir > 0 ? x0 - boxW : x0;
        const lt = texts[li - 1];
        const tagW = lt.tag ? Math.min(boxW * 0.32, 120 * u) : 0;
        ctx.fillStyle = lt.ph ? 'rgba(255,255,255,0.14)' : '#ffffff'; rr(ctx, bx, cy - boxH / 2, boxW, boxH, 8 * u); ctx.fill();
        if (tagW) {
          ctx.fillStyle = lt.tag === '棄権' ? '#b91c1c' : '#4b5563';
          const tx = dir > 0 ? bx + boxW - tagW : bx;
          ctx.save(); rr(ctx, bx, cy - boxH / 2, boxW, boxH, 8 * u); ctx.clip(); ctx.fillRect(tx, cy - boxH / 2, tagW, boxH); ctx.restore();
          const tfs = fitFont(ctx, lt.tag, tagW - 10 * u, fs * 0.72, 700, 9 * u);
          ctx.fillStyle = '#ffffff'; ctx.font = `700 ${tfs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(lt.tag, tx + tagW / 2, cy + tfs * 0.05);
        }
        const nameX = dir > 0 ? bx : bx + tagW;
        const nfs = Math.min(common, fits[li - 1]);
        ctx.fillStyle = lt.ph ? 'rgba(255,255,255,0.75)' : lt.id && lt.id === o.myTeam ? '#b45309' : '#0b1430';
        ctx.font = `900 ${nfs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(lt.name, nameX + (boxW - tagW) / 2, cy + nfs * 0.05);
        return { x: x0, y: cy };
      }
      const pts = nd.kids.map((k) => lay(k, lv - 1));
      const mx = xOf(lv);
      const my = (pts[0].y + pts[1].y) / 2;
      const w = winnerSide(nd.m);
      // 子からの横線と、縦線（勝った側は色を付けて太く）
      pts.forEach((p, i) => {
        const won = w && ((i === 0 && w === 'home') || (i === 1 && w === 'away'));
        ctx.strokeStyle = won ? accent : 'rgba(255,255,255,0.9)'; ctx.lineWidth = won ? lineW * 1.8 : lineW;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(mx, p.y); ctx.lineTo(mx, my); ctx.stroke();
      });
      // 試合の情報（時刻・コート、結果が出たら点数）
      const info = `${toHHMM(nd.m.start_min)} ${courtName(cat.config, nd.m.court)}`;
      const sc = scoreText(nd.m);
      ctx.textAlign = dir > 0 ? 'right' : 'left'; ctx.textBaseline = 'middle';
      const tx = mx - dir * 8 * u;
      if (sc) {
        ctx.fillStyle = accent; ctx.font = `900 ${lfs * 1.15}px ${FONT}`; ctx.fillText(sc, tx, showInfo ? my - lfs * 0.7 : my);
        if (showInfo) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = `700 ${lfs * 0.85}px ${FONT}`; ctx.fillText(info, tx, my + lfs * 0.75); }
      } else if (showInfo) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = `700 ${lfs}px ${FONT}`; ctx.fillText(info, tx, my); }
      return { x: mx, y: my, w };
    };
    return { out: lay(node, levels), colW };
  };

  const crown = (cx, cy, s) => {
    ctx.fillStyle = accent; ctx.beginPath();
    ctx.moveTo(cx - s, cy + s * 0.55); ctx.lineTo(cx - s, cy - s * 0.35); ctx.lineTo(cx - s * 0.45, cy + s * 0.05); ctx.lineTo(cx, cy - s * 0.6);
    ctx.lineTo(cx + s * 0.45, cy + s * 0.05); ctx.lineTo(cx + s, cy - s * 0.35); ctx.lineTo(cx + s, cy + s * 0.55); ctx.closePath(); ctx.fill();
  };
  const champName = () => {
    const w = winnerSide(root.m);
    if (root.m.status !== 'confirmed' || !w) return null;
    const info = sideInfo(root.m, w, cat, cache);
    return info.team ? info.team.name : info.text;
  };
  // 列の見出し：列の幅に収まる大きさで（狭いときは日時を2行に分ける）
  const headText = (x, lines, colW) => {
    const maxW = colW * 0.94;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const f1 = fitFont(ctx, lines[0], maxW, 17 * u, 900, 9 * u);
    ctx.fillStyle = '#ffffff'; ctx.font = `900 ${f1}px ${FONT}`; ctx.fillText(lines[0], x, headY + 18 * u);
    const f2 = fitFont(ctx, lines[1], maxW, 14 * u, 700, 9 * u);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    if (f2 >= 11 * u || !lines[1].includes(' ')) { ctx.font = `700 ${f2}px ${FONT}`; ctx.fillText(lines[1], x, headY + 38 * u); return; }
    const [a, b] = lines[1].split(' ');
    const f3 = fitFont(ctx, a.length > b.length ? a : b, maxW, 13 * u, 700, 8 * u);
    ctx.font = `700 ${f3}px ${FONT}`; ctx.fillText(a, x, headY + 34 * u); ctx.fillText(b, x, headY + 34 * u + f3 * 1.15);
  };

  const otherY = others.length ? 30 * u * Math.min(others.length, 3) + 8 * u : 0;
  const bodyBot = bottom - otherY;
  if (!two) {
    const boxW = Math.min(380 * u, W * 0.36);
    const champW = 190 * u;
    const x0 = pad + boxW, x1 = W - pad - champW;
    const { out, colW } = drawSide(root, D, x0, x1, bodyTop, bodyBot, 1, boxW);
    for (let lv = 1; lv <= D; lv++) if (byLevel[lv]) headText(x0 + (lv - 0.5) * colW, roundLabel(byLevel[lv]), colW);
    // 決勝の先：冠と優勝チーム
    ctx.strokeStyle = out.w ? accent : 'rgba(255,255,255,0.9)'; ctx.lineWidth = out.w ? lineW * 1.8 : lineW;
    ctx.beginPath(); ctx.moveTo(out.x, out.y); ctx.lineTo(out.x + 30 * u, out.y); ctx.stroke();
    crown(out.x + 30 * u + 34 * u, out.y, 26 * u);
    const cn = champName();
    if (cn) { const s = fitFont(ctx, cn, champW - 20 * u, 26 * u, 900, 12 * u); ctx.fillStyle = '#fff'; ctx.font = `900 ${s}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(cn, out.x + 10 * u, out.y + 46 * u); ctx.fillStyle = accent; ctx.font = `900 ${15 * u}px ${FONT}`; ctx.fillText('優勝', out.x + 10 * u, out.y + 74 * u); }
  } else {
    // 左右から中央の決勝へ
    const finalW = 210 * u;
    const boxW = Math.min(220 * u, W * 0.21);
    const L = D - 1;
    const lx0 = pad + boxW, lx1 = W / 2 - finalW / 2 - 14 * u;
    const rx0 = W - pad - boxW, rx1 = W / 2 + finalW / 2 + 14 * u;
    const left = drawSide(root.kids[0], L, lx0, lx1, bodyTop, bodyBot, 1, boxW);
    const right = drawSide(root.kids[1], L, rx0, rx1, bodyTop, bodyBot, -1, boxW);
    for (let lv = 1; lv <= L; lv++) if (byLevel[lv]) { const lab = roundLabel(byLevel[lv]); headText(lx0 + (lv - 0.5) * left.colW, lab, left.colW); headText(rx0 - (lv - 0.5) * right.colW, lab, right.colW); }
    const w = winnerSide(root.m);
    const fy = (left.out.y + right.out.y) / 2;
    [[left.out, 'home', W / 2 - finalW / 2], [right.out, 'away', W / 2 + finalW / 2]].forEach(([p, side, ex]) => {
      const won = w === side;
      ctx.strokeStyle = won ? accent : 'rgba(255,255,255,0.9)'; ctx.lineWidth = won ? lineW * 1.8 : lineW;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(ex, p.y); ctx.stroke();
    });
    // 中央の決勝の箱
    const fh = 132 * u, fx = W / 2 - finalW / 2, fyTop = fy - fh / 2;
    ctx.fillStyle = 'rgba(11,20,48,0.92)'; rr(ctx, fx, fyTop, finalW, fh, 14 * u); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 3 * u; rr(ctx, fx, fyTop, finalW, fh, 14 * u); ctx.stroke();
    crown(W / 2, fyTop - 46 * u, 30 * u);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = accent; ctx.font = `800 ${14 * u}px ${FONT}`; ctx.fillText('FINAL', W / 2, fyTop + 24 * u);
    ctx.fillStyle = '#ffffff'; ctx.font = `900 ${34 * u}px ${FONT}`; ctx.fillText(strip(root.m.label).replace(/\s*\d+$/, '') || '決勝', W / 2, fyTop + 60 * u);
    const sc = scoreText(root.m);
    const cn = champName();
    ctx.font = `700 ${15 * u}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(sc ? `${sc}` : `${toHHMM(root.m.start_min)} ${courtName(cat.config, root.m.court)}`, W / 2, fyTop + 94 * u);
    if (cn) { const s = fitFont(ctx, cn, finalW - 16 * u, 22 * u, 900, 11 * u); ctx.fillStyle = accent; ctx.font = `900 ${s}px ${FONT}`; ctx.fillText(`優勝 ${cn}`, W / 2, fyTop + fh + 30 * u); }
  }

  // 3位決定戦など（木の外の試合）は下に1行ずつ
  if (others.length) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    others.slice(0, 3).forEach((m, i) => {
      const hn = sideInfo(m, 'home', cat, cache), an = sideInfo(m, 'away', cat, cache);
      const nm = (x) => (x.placeholder ? strip(x.text) : (x.team && x.team.name) || x.text);
      const sc = scoreText(m);
      const line = `${strip(m.label).replace(/\s*\d+$/, '')}　${nm(hn)} ${sc || 'vs'} ${nm(an)}　${toHHMM(m.start_min)} ${courtName(cat.config, m.court)}`;
      const s = fitFont(ctx, line, W - pad * 2, 18 * u, 700, 10 * u);
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `700 ${s}px ${FONT}`; ctx.fillText(line, W / 2, bodyBot + 18 * u + i * 30 * u);
    });
  }
  // 下部：会場・日付と INFINEX
  const fb = H - lift - 30 * u;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = Math.max(1, 1.5 * u);
  ctx.beginPath(); ctx.moveTo(pad, fb - 34 * u); ctx.lineTo(W - pad, fb - 34 * u); ctx.stroke();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
  const ff = fitFont(ctx, o.footer || '', W - pad * 2 - 170 * u, 18 * u, 700, 10 * u); ctx.font = `700 ${ff}px ${FONT}`; ctx.fillText(o.footer || '', pad, fb - 10 * u);
  ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = `900 ${20 * u}px ${FONT}`; ctx.fillText('INFINEX', W - pad, fb - 10 * u);
  return { two, leaves: allLeaves.length };
}

// トーナメント表（SNS画像）の画面：管理画面・大会運営者の［SNS画像］から
export function openBracketPoster(t, categories, catId) {
  const cats = categories.filter((c) => bracketSections(c).length);
  if (!cats.length) { toast('トーナメントがありません', true); return; }
  const cat0 = cats.find((c) => c.id === catId) || cats[0];
  const o = { catId: cat0.id, section: bracketSections(cat0)[0].name, size: 'sns', accent: 'gold', theme: 'navy', layout: 'auto' };
  const defaults = () => {
    const cat = cats.find((c) => c.id === o.catId);
    if (!bracketSections(cat).some((s) => s.name === o.section)) o.section = bracketSections(cat)[0].name;
    o.title = t.name; o.subtitle = `${cat.name} ${o.section || '決勝トーナメント'}`;
    o.footer = [t.venue, periodLabel(t)].filter(Boolean).join('　');
  };
  defaults();
  const canvas = h('canvas', { class: 'poster-canvas' });
  const paint = latestPainter(canvas);
  const body = h('div', { class: 'poster' });
  const redraw = () => { const cat = cats.find((c) => c.id === o.catId); paint((c) => drawBracketImage(c, t, cat, o)); };
  const sel = (label, key, opts, after) => h('label', { class: 'field' }, h('span', null, label), h('select', { onchange: (e) => { o[key] = e.target.value; if (after) after(); draw(); redraw(); } },
    opts.map(([v, l]) => h('option', { value: v, selected: o[key] === v }, l))));
  const txt = (label, key) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', value: o[key], oninput: (e) => { o[key] = e.target.value; redraw(); } }));
  const draw = () => {
    const cat = cats.find((c) => c.id === o.catId);
    mount(body, h('div', { class: 'poster-preview' }, canvas), h('div', { class: 'poster-form' },
      cats.length > 1 ? sel('カテゴリ', 'catId', cats.map((c) => [c.id, c.name]), defaults) : null,
      bracketSections(cat).length > 1 ? sel('トーナメント', 'section', bracketSections(cat).map((s) => [s.name, s.name || '決勝トーナメント']), defaults) : null,
      sel('形', 'size', SNS_SIZE_OPTS),
      sel('並べ方', 'layout', [['auto', '自動（チームが多いときは左右から）'], ['one', '左から右へ'], ['two', '左右から中央の決勝へ']]),
      sel('背景', 'theme', Object.entries(BRACKET_THEMES).map(([k, v]) => [k, v[0]])),
      sel('アクセントの色', 'accent', Object.entries(ACCENTS).map(([k, v]) => [k, v[0]])),
      txt('タイトル', 'title'), txt('サブタイトル', 'subtitle'), txt('下部の文字', 'footer'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '試合の結果が確定すると、勝ったチームの線に色が付き、点数が入ります。')));
  };
  draw();
  modal({ title: 'トーナメント表（SNS画像）', content: body, actions: [
    { label: '閉じる', kind: 'btn-ghost' },
    { label: '画像を保存', kind: 'btn-primary', onClick: () => { const cat = cats.find((c) => c.id === o.catId); saveImages(canvas, `${t.name}_${cat.name}_${o.section || 'トーナメント'}`.replace(/[\\/:*?"<>|\s]+/g, '_')); return true; } },
  ] });
  redraw();
}
const periodLabel = (t) => {
  if (!t.date) return '';
  const f = (d) => { const x = new Date(`${d}T00:00:00`); return `${x.getFullYear()}.${x.getMonth() + 1}.${x.getDate()}`; };
  return t.end_date && t.end_date > t.date ? `${f(t.date)} - ${f(t.end_date)}` : f(t.date);
};
