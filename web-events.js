// エキシビジョン・余興の枠と、空いたコートのトレーニングマッチの登録（大会の管理者・大会運営者）
// 試合の表には入れない（順位・トーナメントは変わらない）。エキシビジョンは、重なる試合を後ろへずらすこともできる
import { api } from './web-api.js';
import { h, mount, modal, confirmDialog, toast, run, toHHMM } from './web-ui.js';
import { teamMap, courtName, dayOf, dayLabel, dayTotal, matchLengthFor, eventsOf, evTime, evGap, evCourts, evSide, eventCard } from './web-views.js';

const EX_TITLES = ['エキシビジョンマッチ', 'リフティング大会', 'PK大会', 'キックターゲット', '表彰式', '開会式'];
const hm = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const pad = (n) => String(n).padStart(2, '0');
const toInput = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

// その日・その時間に、コートが試合や枠で埋まっているか
function courtBusy(cat, day, start, len, court, ignoreId = null) {
  const cfg = cat.config;
  const end = start + len;
  const m = cat.matches.find((x) => x.court === court && dayOf(cfg, x.slot) === day && x.start_min < end && x.start_min + matchLengthFor(cfg, x) > start);
  if (m) return `試合 ${toHHMM(m.start_min)}〜`;
  const ev = eventsOf(cat).find((x) => x.id !== ignoreId && x.day === day && (x.scope === 'all' || x.courts.includes(court)) && x.start < end && x.start + x.len > start);
  return ev ? ev.title : null;
}

// エキシビジョンと重なる・その後のまだの試合（後ろへずらす対象）と、ずらす分
// 全体のときは全コート、1コートのときはそのコートだけ。終わった後の空き時間（gap）までを空ける
function shiftPlan(cat, ev) {
  const cfg = cat.config;
  const end = ev.start + ev.len + (Number(ev.gap) || 0);
  const onCourts = cat.matches.filter((m) => (ev.scope === 'all' || ev.courts.includes(m.court)) && dayOf(cfg, m.slot) === ev.day && m.status === 'none' && m.start_min + matchLengthFor(cfg, m) > ev.start);
  const overlap = onCourts.filter((m) => m.start_min < end);
  if (!overlap.length) return null;
  const minutes = end - Math.min(...overlap.map((m) => m.start_min));
  return { ids: onCourts.map((m) => m.id), minutes, count: onCourts.length, overlap: overlap.length };
}

export function openEventEditor(t, cat, ev, kind, reload, preset = {}) {
  const cfg = cat.config;
  kind = ev ? ev.kind : kind;
  const tm = kind === 'tm';
  const days = dayTotal(cfg);
  const len0 = tm ? matchLengthFor(cfg, cat.matches[0] || {}) : 30;
  const f = {
    title: ev ? ev.title : tm ? 'トレーニングマッチ' : EX_TITLES[0],
    day: ev ? ev.day : preset.day ?? 0,
    start: ev ? toInput(ev.start) : preset.start != null ? toInput(preset.start) : '',
    len: ev ? ev.len : len0,
    courts: new Set(ev ? ev.courts : preset.court != null ? [preset.court] : !tm ? Array.from({ length: cfg.courts }, (_, c) => c) : []),
    scope: ev ? (ev.scope || (ev.courts.length >= cfg.courts ? 'all' : 'court')) : 'all',
    gap: ev && ev.gap ? ev.gap : 0,
    home: ev && ev.home ? (ev.home.id || `name:${ev.home.name}`) : '', away: ev && ev.away ? (ev.away.id || `name:${ev.away.name}`) : '',
    homeName: ev && ev.home && ev.home.name ? ev.home.name : '', awayName: ev && ev.away && ev.away.name ? ev.away.name : '',
    hs: ev && ev.hs != null ? ev.hs : '', as: ev && ev.as != null ? ev.as : '',
    note: ev ? ev.note : '', shift: !ev,
  };
  // その日の試合の開始時刻（選びやすいように）
  const timesOf = (d) => [...new Set(cat.matches.filter((m) => dayOf(cfg, m.slot) === d).map((m) => m.start_min))].sort((a, b) => a - b);
  const teams = [...cat.teams].sort((a, b) => String(a.group_label || '').localeCompare(String(b.group_label || '')) || a.name.localeCompare(b.name, 'ja'));
  const body = h('div');
  const draw = () => {
    const start = hm(f.start);
    const len = Number(f.len) || 0;
    const teamSel = (key, nameKey, label) => h('label', { class: 'field' }, h('span', null, label),
      h('select', { onchange: (e) => { f[key] = e.target.value; draw(); } },
        h('option', { value: '' }, '選んでください'),
        teams.map((x) => h('option', { value: x.id, selected: f[key] === x.id }, x.group_label ? `${x.name}（${x.group_label}組）` : x.name)),
        h('option', { value: 'name:', selected: f[key].startsWith('name:') }, '一覧にないチーム（名前を入れる）')),
      f[key].startsWith('name:') ? h('input', { type: 'text', maxlength: 40, placeholder: 'チーム名', value: f[nameKey], oninput: (e) => { f[nameKey] = e.target.value; } }) : null);
    const all = !tm && f.scope === 'all';
    const one = tm || f.scope === 'court';
    const gap = Number(f.gap) || 0;
    const plan = !tm && start != null && len && f.courts.size ? shiftPlan(cat, { day: f.day, start, len, gap, scope: f.scope, courts: [...f.courts] }) : null;
    const setScope = (v) => { f.scope = v; if (v === 'court' && f.courts.size > 1) f.courts = new Set([...f.courts].slice(0, 1)); if (v === 'all' && !f.courts.size) f.courts = new Set(Array.from({ length: cfg.courts }, (_, c) => c)); draw(); };
    mount(body, h('div', { class: 'stack ev-form' },
      tm ? h('p', { class: 'muted small', style: { margin: 0 } }, '空いているコートで行う練習試合です。順位・トーナメントには入りません。保護者の画面の日程にも出ます。')
        : h('p', { class: 'muted small', style: { margin: 0 } }, 'その時間・コートを、エキシビジョンや余興（リフティング大会など）に使います。順位・トーナメントには入りません。保護者の画面の日程にも出ます。'),
      tm ? null : h('div', { class: 'field' }, h('span', null, '使い方'),
        h('div', { class: 'ev-scope' },
          h('button', { class: `ev-scope-b${all ? ' on' : ''}`, type: 'button', 'aria-pressed': String(all), onclick: () => setScope('all') },
            h('b', null, '全体の休憩にする'), h('small', null, 'この時間は全部のコートの試合を止めます。ずらすときも全コートをずらします')),
          h('button', { class: `ev-scope-b${!all ? ' on' : ''}`, type: 'button', 'aria-pressed': String(!all), onclick: () => setScope('court') },
            h('b', null, '1つのコートだけで行う'), h('small', null, 'ほかのコートの試合はそのまま進めます。ずらすのはそのコートだけです')))),
      tm ? null : h('label', { class: 'field' }, h('span', null, '名前'),
        h('input', { type: 'text', maxlength: 40, value: f.title, oninput: (e) => { f.title = e.target.value; } }),
        h('div', { class: 'chips', style: { marginTop: '6px' } }, EX_TITLES.map((x) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(f.title === x), onclick: () => { f.title = x; draw(); } }, x)))),
      days > 1 ? h('label', { class: 'field' }, h('span', null, '日'),
        h('select', { onchange: (e) => { f.day = Number(e.target.value); draw(); } }, Array.from({ length: days }, (_, d) => h('option', { value: d, selected: f.day === d }, dayLabel(cat, d, t, true))))) : null,
      h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' } },
        h('label', { class: 'field', style: { flex: '1 1 140px' } }, h('span', null, '開始'),
          h('input', { type: 'time', step: 300, value: f.start, onchange: (e) => { f.start = e.target.value; draw(); } })),
        h('label', { class: 'field', style: { flex: '1 1 120px' } }, h('span', null, '長さ（分）'),
          h('input', { type: 'number', min: 5, max: 600, step: 5, value: f.len, onchange: (e) => { f.len = e.target.value; draw(); } }))),
      timesOf(f.day).length ? h('div', { class: 'chips ev-times' }, h('span', { class: 'muted small' }, '試合の時刻から選ぶ：'),
        timesOf(f.day).map((m) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(start === m), onclick: () => { f.start = toInput(m); draw(); } }, toHHMM(m)))) : null,
      tm ? null : h('div', { class: 'field' }, h('span', null, '終わった後の空き時間（次の試合までの間）'),
        h('div', { class: 'chips ev-times' }, [0, 5, 10, 15, 20, 30].map((g) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(gap === g), onclick: () => { f.gap = g; draw(); } }, g ? `${g}分あける` : 'すぐ開始')),
          h('input', { type: 'number', min: 0, max: 120, step: 5, value: gap, style: { width: '84px' }, 'aria-label': '空き時間（分）', onchange: (e) => { f.gap = Math.max(0, Math.min(120, Number(e.target.value) || 0)); draw(); } }), h('span', { class: 'muted small' }, '分')),
        start != null && len ? h('small', { class: 'muted' }, `${toHHMM(start)}〜${toHHMM(start + len)}${gap ? `、そのあと${gap}分あけて${toHHMM(start + len + gap)}から試合を再開` : '、終わったらすぐ試合を再開'}`) : null),
      h('div', { class: 'field' }, h('span', null, tm ? 'コート（空いているコートを選ぶ）' : all ? '会場にするコート（複数選べます。ほかのコートもこの時間は止まります）' : 'コート（1つ選ぶ）'),
        h('div', { class: 'ev-courts' }, Array.from({ length: cfg.courts }, (_, c) => {
          const busy = start != null && len ? courtBusy(cat, f.day, start, len, c, ev && ev.id) : null;
          const on = f.courts.has(c);
          const disabled = tm && !!busy && !on;
          return h('button', { class: `ev-court${on ? ' on' : ''}${busy ? ' busy' : ''}`, type: 'button', disabled, 'aria-pressed': String(on),
            onclick: () => { if (one) f.courts = new Set([c]); else if (on) f.courts.delete(c); else f.courts.add(c); draw(); } },
          h('b', null, courtName(cfg, c)), h('small', null, start == null || !len ? '時刻を入れてください' : busy ? `使用中：${busy}` : '空き'));
        }),
        all && cfg.courts > 1 ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.courts = new Set(Array.from({ length: cfg.courts }, (_, c) => c)); draw(); } }, '全コート') : null)),
      tm ? h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap' } }, h('div', { style: { flex: '1 1 200px' } }, teamSel('home', 'homeName', 'チーム1')), h('div', { style: { flex: '1 1 200px' } }, teamSel('away', 'awayName', 'チーム2'))) : null,
      tm && ev ? h('div', { class: 'row', style: { gap: '10px', alignItems: 'flex-end' } },
        h('label', { class: 'field', style: { width: '110px' } }, h('span', null, '得点（任意）'), h('input', { type: 'number', min: 0, max: 99, value: f.hs, oninput: (e) => { f.hs = e.target.value; } })),
        h('span', { style: { paddingBottom: '10px' } }, '－'),
        h('label', { class: 'field', style: { width: '110px' } }, h('span', null, '　'), h('input', { type: 'number', min: 0, max: 99, value: f.as, oninput: (e) => { f.as = e.target.value; } }))) : null,
      h('label', { class: 'field' }, h('span', null, 'ひとこと（任意。保護者の画面に出ます）'),
        h('input', { type: 'text', maxlength: 200, value: f.note, placeholder: tm ? '例：試合のないチームどうしの練習試合です' : '例：各チーム2名ずつ参加。景品あり', oninput: (e) => { f.note = e.target.value; } })),
      plan ? h('label', { class: 'check ev-shift' }, h('input', { type: 'checkbox', checked: f.shift, onchange: (e) => { f.shift = e.target.checked; } }),
        h('span', null, `この時間${gap ? '（空き時間を含む）' : ''}と重なる試合が${plan.overlap}試合あります。${all ? '全コート' : courtName(cfg, [...f.courts][0])}のその後の試合（${plan.count}試合）を${plan.minutes}分うしろへずらす`)) : null));
  };
  draw();
  modal({ title: ev ? (tm ? 'トレーニングマッチを直す' : 'エキシビジョンを直す') : (tm ? 'トレーニングマッチを追加' : 'エキシビジョン・余興を追加'), content: body,
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
      const start = hm(f.start);
      if (start == null) { toast('開始の時刻を入れてください', true); return true; }
      if (!f.courts.size) { toast('コートを選んでください', true); return true; }
      const side = (v, name) => (v.startsWith('name:') ? { name: name.trim() } : v ? { id: v } : null);
      const payload = { id: ev && ev.id, kind, title: f.title, day: f.day, start, len: Number(f.len), courts: [...f.courts], note: f.note };
      if (!tm) Object.assign(payload, { scope: f.scope, gap: Number(f.gap) || 0 });
      if (tm) Object.assign(payload, { home: side(f.home, f.homeName), away: side(f.away, f.awayName), hs: f.hs, as: f.as });
      const plan = !tm && f.shift ? shiftPlan(cat, payload) : null;
      const ok = await run(() => api('POST', `/api/admin/categories/${cat.id}/events`, { action: 'save', ev: payload }), plan ? null : '保存しました');
      if (!ok) return true;
      if (plan) await run(() => api('POST', `/api/admin/categories/${cat.id}/retime`, { op: 'picked', ids: plan.ids, minutes: plan.minutes, day: f.day }), `保存して、${plan.count}試合を${plan.minutes}分ずらしました`);
      await reload();
      return undefined;
    } }] });
}

export async function deleteEvent(cat, ev, reload) {
  if (!(await confirmDialog(`「${ev.title}」を削除します`, 'ずらした試合の時刻は元に戻りません（戻すときは［時間の調整］の［直前の調整を元に戻す］）。', '削除する', true))) return;
  if (await run(() => api('POST', `/api/admin/categories/${cat.id}/events`, { action: 'delete', id: ev.id }), '削除しました')) await reload();
}

// 一覧と追加のボタン（日程の画面・運営タブ）
export function eventsPanel(t, cat, reload, { canEdit = true } = {}) {
  const list = eventsOf(cat);
  const cfg = cat.config;
  const cache = { teams: teamMap(cat) };
  const days = dayTotal(cfg);
  return h('section', { class: 'panel ev-panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'エキシビジョン・トレーニングマッチ'), h('span', { class: 'spacer' }),
      canEdit ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openEventEditor(t, cat, null, 'ex', reload) }, '＋ エキシビジョン・余興') : null,
      canEdit ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openEventEditor(t, cat, null, 'tm', reload) }, '＋ トレーニングマッチ') : null),
    h('details', { class: 'hint-fold' }, h('summary', null, '使い方'), h('p', { class: 'muted small' }, 'エキシビジョン・余興は、決めた時間とコートを試合以外に使う枠です。トレーニングマッチは、空いているコートで行う練習試合です。どちらも順位には入らず、保護者の画面の日程とPDFに出ます。', canEdit && cat.matches.length ? 'パソコンの［組み分け・日程］の表では、空いた枠の［＋ TM］からも入れられます。' : '')),
    list.length ? h('div', { class: 'ev-list' }, list.map((ev) => h('div', { class: 'ev-item' },
      h('div', { class: 'ev-when' }, days > 1 ? h('small', null, dayLabel(cat, ev.day, t, true)) : null, h('b', null, evTime(ev)), h('span', null, evCourts(cfg, ev)), evGap(ev) ? h('small', { class: 'muted' }, evGap(ev)) : null),
      h('div', { class: 'ev-what' }, h('span', { class: `flag ${ev.kind === 'tm' ? 'flag-tm' : 'flag-ex'}` }, ev.kind === 'tm' ? 'TM' : 'エキシビジョン'),
        h('b', null, ev.kind === 'tm' ? `${evSide(cat, ev.home, cache).text} vs ${evSide(cat, ev.away, cache).text}${ev.hs != null && ev.as != null ? `（${ev.hs}-${ev.as}）` : ''}` : ev.title)),
      canEdit ? h('div', { class: 'ev-act' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openEventEditor(t, cat, ev, ev.kind, reload) }, ev.kind === 'tm' ? '直す・得点' : '直す'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => deleteEvent(cat, ev, reload) }, '削除')) : null)))
      : h('p', { class: 'muted small' }, 'まだ登録はありません。'));
}

export { eventCard };
