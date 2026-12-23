import { api, ApiError } from './web-api.js';
const apiBase = api;
import { openSnsChooser } from './web-poster.js';
import { PREFS, parseLine, buildIndex, matchRow, teamName, splitSuffix, normKey, looseKey } from './web-teammaster.js';
import { openPrintDialog, printParking, periodText as printPeriod } from './web-print.js';
import { openOutlineEditor, openOutlineDialog, openPresetList, defaultOutline } from './web-outline.js';
import { h, mount, modal, confirmDialog, toast, store, poller, run, copyText, resizeImage, toHHMM, fromHHMM, formatDate, todayStr, nowMin, formatUpdated, icon, resizeBanner, MANUALS, manualLink, markFetched, refreshButton, cleanScore, headActions, headHelp, resizePhoto, lineButton, lineShareUrl, stateBadge, sortByState, tourCard, agendaList, mapUrl, venueAddressOf, catBadges, ageColor, nameCounts, periodLabel } from './web-ui.js';
import { openReportLink } from './web-report.js';
import { awardsCard, closingView, noticesPanel, openTemplates, pickTemplate } from './web-closing.js';
import { eventsPanel, openEventEditor } from './web-events.js';
import { openRetime as opsRetime, openWithdraw as opsWithdraw, openTmOpponent as opsTmOpponent, warningsList, teamReportPanel } from './web-ops.js';

// チームロゴを選んだとき：背景の透明化・描き直しの案を見せて選んでもらう（部品は使うときだけ読み込む）。
// 選んだあとは欄を空に戻し、同じ画像をもう一度選べるようにする
async function chooseTeamLogo(e) {
  const input = e.target, file = input.files[0];
  const v = await run(async () => (await import('./web-logo.js')).pickTeamLogo(file));
  input.value = '';
  return v || null;
}

// 写真販売サイト（MUGEN PHOTO）で読み込むファイル（大会・チーム・試合の日時とコート）をダウンロードする
async function exportForPhoto(t) {
  await run(async () => {
    const data = await api('GET', `/api/admin/tournaments/${t.id}/photo-export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${t.name.replace(/[\\/:*?"<>|]/g, '_')}_写真販売用.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`書き出しました（チーム ${data.teams.length}・試合 ${data.matches.length}）。写真販売サイトの「大会を読み込む」で使えます`);
  });
}
import { evTime, evCovers, evCourts, evSide, teamMap, codeMap, sideInfo, courtName, matchLength, matchLengthFor, manualLabel, planBrackets, standingsView, bracketView, TIEBREAK_LABEL, dayOf, dayTotal, dayLabel, dayDate, absMin, refBadge, setRefereeMode, refereeCounts, REF_MODES, isRankLeague, finishedTeamsView, tmSide, statusOf } from './web-views.js';

const STATUS = {
  draft: { label: '準備中', note: '閲覧ページは非公開です。自由に編集できます。' },
  published: { label: '公開中', note: '閲覧ページを公開しています。組み合わせの編集もできます。' },
  live: { label: '開催中', note: '組み合わせは固定され、結果の確定とコートごとの時間調整ができます。' },
  finished: { label: '終了', note: '結果の閲覧のみです。' },
};
const CATEGORY_NAMES = ['U7', 'U8', 'U9', 'U10', 'U11', 'U12'];
const FORMAT_LABEL = { league: 'リーグ戦', knockout: 'トーナメント', league_knockout: 'リーグ戦＋トーナメント' };
const RANK_LABEL = { top3: '1〜3位を決める（3位決定戦あり）', top3_shared: '1〜3位を決める（3位は2チーム）', all: '全順位を決める（順位決定戦）' };

const PLAN_LABEL = { top: '上位チームだけでトーナメント', all: '全チームで1つのトーナメント', split: '上位トーナメントと下位トーナメント', split3: '上位・中位・下位トーナメント', byrank: '同じ順位どうしでトーナメント', custom: '自由に設定する' };

// 管理画面での見積もり（実際の組み分け前でも、チーム数と組数から人数を推定する）
function estimateGroupSizes(f, cat) {
  const labels = Array.from({ length: Math.max(1, f.groups) }, (_, i) => String.fromCharCode(65 + i));
  const assigned = cat.teams.filter((t) => t.group_label);
  if (assigned.length === cat.teams.length && assigned.length) {
    const sizes = {};
    for (const t of assigned) sizes[t.group_label] = (sizes[t.group_label] || 0) + 1;
    if (Object.keys(sizes).length === labels.length) return sizes;
  }
  const n = Math.max(cat.teams.length, labels.length * 2);
  return Object.fromEntries(labels.map((l, i) => [l, Math.floor(n / labels.length) + (i < n % labels.length ? 1 : 0)]));
}

function expandPlanPreview(plan, maxRank) {
  const list = expandPlanBase(plan, maxRank);
  const formats = plan.formats || {};
  return list.map((b, i) => {
    const format = (plan.type === 'custom' ? b.format : formats[i]) === 'league' ? 'league' : 'knockout';
    return { ...b, index: i, format, name: format === 'league' && plan.type !== 'custom' ? b.name.replace(/トーナメント$/, 'リーグ') : b.name };
  });
}
function expandPlanBase(plan, maxRank) {
  const k = Math.max(1, Math.min(maxRank, Number(plan.k) || 2));
  if (plan.type === 'all') return [{ name: '決勝トーナメント', from: 1, to: maxRank }];
  if (plan.type === 'split') return [{ name: '上位トーナメント', from: 1, to: k }, { name: '下位トーナメント', from: k + 1, to: maxRank }].filter((b) => b.from <= b.to);
  if (plan.type === 'split3') {
    const m = Math.max(1, Math.min(maxRank, Number(plan.m) || k));
    return [{ name: '上位トーナメント', from: 1, to: k }, { name: '中位トーナメント', from: k + 1, to: Math.min(maxRank, k + m) }, { name: '下位トーナメント', from: k + m + 1, to: maxRank }].filter((b) => b.from <= b.to);
  }
  if (plan.type === 'byrank') return Array.from({ length: maxRank }, (_, i) => ({ name: `${i + 1}位トーナメント`, from: i + 1, to: i + 1 }));
  if (plan.type === 'custom') return (plan.brackets || []).map((b) => ({ ...b, from: Number(b.from) || 1, to: Math.min(Number(b.to) || 1, maxRank) })).filter((b) => b.from <= b.to);
  return [{ name: '決勝トーナメント', from: 1, to: k }];
}

function knockoutPlanPanel(f, cat, redraw) {
  const plan = f.knockoutPlan || (f.knockoutPlan = { type: 'top', k: f.advance || 2, mode: f.rankMode || 'top3', brackets: [] });
  const sizes = estimateGroupSizes(f, cat);
  const maxRank = Math.max(...Object.values(sizes));
  // 各トーナメントのチーム数と、決まる順位（全体の通し順位）
  let offset = 0;
  const preview = expandPlanPreview(plan, maxRank).map((b) => {
    let n = 0;
    for (let r = b.from; r <= b.to; r++) for (const v of Object.values(sizes)) if (v >= r) n++;
    const range = b.from === b.to ? `各組${b.from}位` : `各組${b.from}〜${b.to}位`;
    const mode = b.format === 'league' ? 'all' : b.mode || plan.mode; // リーグ戦は全員の順位が決まる
    const first = offset + 1;
    // 3位決定戦ありなら4位まで、3位が2チームなら3位まで、全順位なら全員
    const decided = n < 2 ? null
      : mode === 'all' ? (n === 2 ? `${first}・${first + 1}位` : `${first}〜${offset + n}位`)
        : n >= 4 ? (mode === 'top3' ? `${first}〜${first + 3}位` : `${first}〜${first + 2}位`)
          : n === 3 ? `${first}〜${first + 2}位` : `${first}・${first + 1}位`;
    offset += n;
    const games = b.format === 'league' ? (n * (n - 1)) / 2 : null;
    return { name: b.name, range, n, decided, index: b.index, format: b.format, games, warn: n < 2 ? '2チーム未満のため作られません' : null };
  });
  const set = (patch) => { Object.assign(plan, patch); redraw(); };

  const custom = plan.type === 'custom' ? h('div', { class: 'stack', style: { marginTop: '12px' } },
    (plan.brackets || []).map((b, i) => h('div', { class: 'grid-form', style: { padding: '12px', background: 'var(--surface-2)', borderRadius: '14px' } },
      h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, '名前'), h('input', { type: 'text', value: b.name || '', oninput: (e) => { b.name = e.target.value; } })),
      h('label', { class: 'field' }, h('span', null, '各組の何位から'), h('input', { type: 'number', min: 1, max: 16, value: b.from, oninput: (e) => { b.from = Number(e.target.value); }, onchange: redraw })),
      h('label', { class: 'field' }, h('span', null, '何位まで'), h('input', { type: 'number', min: 1, max: 16, value: b.to, oninput: (e) => { b.to = Number(e.target.value); }, onchange: redraw })),
      h('label', { class: 'field' }, h('span', null, '形式'), h('select', { 'data-bracket-format': i, onchange: (e) => {
        b.format = e.target.value;
        // 名前の末尾が「トーナメント」「リーグ」なら、形式に合わせて変える（自分で付けた名前はそのまま）
        if (b.format === 'league') b.name = String(b.name || '').replace(/トーナメント$/, 'リーグ');
        else b.name = String(b.name || '').replace(/リーグ$/, 'トーナメント');
        redraw();
      } },
        [['knockout', 'トーナメント'], ['league', 'リーグ戦（総当たり）']].map(([v, l]) => h('option', { value: v, selected: (b.format || 'knockout') === v }, l)))),
      b.format === 'league' ? h('p', { class: 'muted small', style: { margin: 0, alignSelf: 'end' } }, '全チームの順位を決めます') : h('label', { class: 'field' }, h('span', null, '順位の決め方'), h('select', { onchange: (e) => { b.mode = e.target.value; redraw(); } },
        Object.entries(RANK_LABEL).map(([v, l]) => h('option', { value: v, selected: (b.mode || plan.mode) === v }, l)))),
      h('div', { style: { gridColumn: '1 / -1' } }, h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { plan.brackets.splice(i, 1); redraw(); } }, 'このトーナメントを削除')))),
    h('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
      const last = (plan.brackets || []).at(-1);
      const from = last ? Number(last.to) + 1 : 1;
      plan.brackets = [...(plan.brackets || []), { name: `トーナメント${(plan.brackets || []).length + 1}`, from, to: from, mode: plan.mode }];
      redraw();
    } }, '＋ トーナメントを追加')) : null;

  return h('div', { style: { marginTop: '16px' } },
    h('h3', { style: { marginBottom: '8px' } }, '決勝（トーナメント・リーグ戦）'),
    h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, '下の一覧の［トーナメント］［リーグ戦］で、決勝の形を選べます。「予選リーグ → 決勝リーグ」にするときは、［リーグ戦］を選んでください。'),
    h('div', { class: 'grid-form' },
      h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, '進み方'), h('select', { onchange: (e) => {
        const type = e.target.value;
        if (type === 'custom' && !(plan.brackets || []).length) plan.brackets = expandPlanPreview(plan, maxRank).map(({ index, ...b }) => ({ ...b, mode: plan.mode }));
        set({ type });
      } }, Object.entries(PLAN_LABEL).map(([v, l]) => h('option', { value: v, selected: plan.type === v }, l)))),
      plan.type === 'top' || plan.type === 'split' || plan.type === 'split3' ? h('label', { class: 'field' }, h('span', null, plan.type === 'top' ? '各組から進む数' : '上位に進む数（各組）'),
        h('input', { type: 'number', min: 1, max: 16, value: plan.k, inputmode: 'numeric', oninput: (e) => { plan.k = Number(e.target.value); }, onchange: redraw })) : null,
      plan.type === 'split3' ? h('label', { class: 'field' }, h('span', null, '中位に進む数（各組）'),
        h('input', { type: 'number', min: 1, max: 16, value: plan.m || plan.k, inputmode: 'numeric', oninput: (e) => { plan.m = Number(e.target.value); }, onchange: redraw })) : null,
      plan.type !== 'custom' ? h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, '順位の決め方'), h('select', { onchange: (e) => set({ mode: e.target.value }) },
        Object.entries(RANK_LABEL).map(([v, l]) => h('option', { value: v, selected: plan.mode === v }, l)))) : null),
    custom,
    h('div', { class: 'notice', style: { marginTop: '12px' } },
      h('div', { style: { fontWeight: 700, marginBottom: '4px' } }, cat.teams.length ? `いまの${cat.teams.length}チーム・${f.groups}組の場合` : `${f.groups}組の場合（チーム登録後に人数が正確になります）`),
      h('div', { class: 'plan-preview' }, preview.map((p) => h('div', { class: 'pp-row' },
        h('strong', null, p.name),
        h('span', null, `${p.range}（${p.n}チーム${p.games ? `・総当たり${p.games}試合` : ''}）`),
        p.warn ? h('span', { class: 'pp-warn' }, p.warn) : h('span', { class: 'pp-rank' }, `${p.decided}を決定`),
        // 段ごとにトーナメントかリーグ戦かを選ぶ（上位チームだけ・全チームで1つの決勝でも、決勝リーグにできる）
        plan.type !== 'custom' && p.n >= 2 ? h('span', { class: 'pp-fmt', role: 'group', 'aria-label': `${p.name}の形式` },
          [['knockout', 'トーナメント'], ['league', 'リーグ戦']].map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(p.format === v),
            onclick: () => { plan.formats = { ...(plan.formats || {}) }; if (v === 'league') plan.formats[p.index] = 'league'; else delete plan.formats[p.index]; redraw(); } }, l))) : null)))),
    h('p', { class: 'muted small' }, '同じ組のチームができるだけ後で当たるように、組み合わせを自動で決めます。各組の上位1〜2チームが2・4・8組から進む場合は、クロス方式（A組1位 対 B組2位 など）になります。チーム数が2・4・8・16でないときは、上位の組の1位から順にシード（不戦）が入ります。'));
}

// ---------- テンプレート・プリセットの公開（全体管理者のもの） ----------
// 全体管理者：自分（全体管理者）のものに「地域管理者に公開」のチェック。地域管理者：公開されたものに「共通」の印
export function sharedBadge(x, onToggle) {
  if (!x.common) return null;
  if (window.__ycRole !== 'super') return h('span', { class: 'tag done' }, '共通');
  return h('label', { class: 'check share-check', title: 'チェックすると、地域管理者も読み込めるようになります' },
    h('input', { type: 'checkbox', checked: !!x.published, onchange: (e) => onToggle(e.target.checked) }), '地域管理者に公開');
}

// カテゴリの色（取り違え防止）は web-ui.js の ageColor：U9・U10 など年代ごとに決まった色

// ---------- 大会のコピー ----------
function openCopyDialog(t, navigate) {
  // 販売用の無料プラン：大会は1つまで。コピーして次の大会を作り、元の大会は削除する
  const replace = !!(PLAN && PLAN.key !== 'ended' && PLAN.tournaments >= PLAN.maxTournaments && !t.shared);
  const f = { name: replace ? t.name : `${t.name}（コピー）`, date: todayStr(), end_date: todayStr(), scope: replace ? 'teams' : 'all', withResults: false, replaceSource: replace };
  const ok = h('input', { type: 'checkbox' });
  const body = h('div');
  const draw = () => mount(body, h('div', { class: 'stack' },
    h('label', { class: 'field' }, h('span', null, '新しい大会名'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
    h('div', { class: 'grid-form' },
      h('label', { class: 'field' }, h('span', null, '開始日'), h('input', { type: 'date', value: f.date, oninput: (e) => { f.date = e.target.value; } })),
      h('label', { class: 'field' }, h('span', null, '終了日'), h('input', { type: 'date', value: f.end_date, oninput: (e) => { f.end_date = e.target.value; } }))),
    h('div', null,
      h('div', { class: 'small', style: { fontWeight: 700, color: 'var(--ink-2)', marginBottom: '4px' } }, 'コピーする範囲'),
      [['all', '丸ごと', 'カテゴリの設定・チーム・組分け・日程（試合の組み合わせと時刻）・要項・駐車券・スポンサー'],
        ['teams', '設定とチーム', '組分けと日程は作り直します'],
        ['settings', '設定だけ', 'カテゴリの設定（試合時間・形式・判定順など）・要項・駐車券・スポンサー']].map(([k, l, d]) =>
        h('label', { class: `copy-opt${f.scope === k ? ' on' : ''}` },
          h('input', { type: 'radio', name: 'copy-scope', checked: f.scope === k, onchange: () => { f.scope = k; draw(); } }),
          h('span', null, h('strong', null, l), h('small', null, d))))),
    f.scope === 'all' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.withResults, onchange: (e) => { f.withResults = e.target.checked; } }), '試合結果もコピーする（通常はオフ。結果が空の状態で始まります）') : null,
    h('p', { class: 'muted small', style: { margin: 0 } }, '日程は新しい開始日に合わせて日付がずれます（試合の時刻・コートはそのまま）。忘れ物はコピーしません。コピー後は「準備中」の状態で作られます。'),
    replace ? h('div', { class: 'notice error plan-replace' },
      h('strong', null, `コピーが終わると、元の大会「${t.name}」は削除されます`),
      h('p', { style: { margin: '4px 0 8px' } }, `${PLAN.label}で作れる大会は${PLAN.maxTournaments}つまでのためです。元の大会の試合結果・保護者用のURLとQRコードは使えなくなります。残したい結果は、先に印刷やバックアップをしておいてください。`),
      h('label', { class: 'check' }, ok, '元の大会が削除されることを確認しました')) : null));
  draw();
  modal({
    title: replace ? '次の大会を作成（コピー）' : '大会をコピー',
    content: body,
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: replace ? 'コピーして元の大会を削除' : 'コピーして作成', kind: replace ? 'btn-danger' : 'btn-primary', onClick: async () => {
      if (!f.date) { toast('開始日を入力してください', true); return true; }
      if (replace && !ok.checked) { toast('「元の大会が削除されることを確認しました」にチェックを入れてください', true); return true; }
      const r = await run(() => api('POST', `/api/admin/tournaments/${t.id}/copy`, f));
      if (!r) return true;
      if (PLAN && !r.replaced) PLAN.tournaments += 1;
      toast(r.replaced ? '次の大会を作成しました（元の大会は削除しました）' : `コピーしました（${r.categories}カテゴリ・${r.teams}チーム・${r.matches}試合）`);
      navigate(`/admin/t/${r.id}`);
    } }],
  });
}

// ---------- 勝点が並んだときの判定順 ----------
const MANUAL = ['janken', 'lottery'];
function tiebreakEditor(f, redraw) {
  if (f.tiebreak[0] !== 'points') f.tiebreak = ['points', ...f.tiebreak.filter((k) => k !== 'points')];
  const has = (k) => f.tiebreak.includes(k);
  // 本部で決める方法（じゃんけん・抽選）は常に一番後ろ。計算で決まる項目より前には置けない
  const tidy = () => { f.tiebreak = [...f.tiebreak.filter((k) => !MANUAL.includes(k)), ...f.tiebreak.filter((k) => MANUAL.includes(k))]; };
  const toggle = (k, on) => { f.tiebreak = on ? [...f.tiebreak.filter((x) => x !== k), k] : f.tiebreak.filter((x) => x !== k); tidy(); redraw(); };
  const swap = (i, j) => { [f.tiebreak[i], f.tiebreak[j]] = [f.tiebreak[j], f.tiebreak[i]]; tidy(); redraw(); };
  const addable = ['gd', 'gf', 'h2h'].filter((k) => !has(k));
  const rows = f.tiebreak.map((k, i) => {
    const fixed = k === 'points';
    const manual = MANUAL.includes(k);
    const prevOk = i > 1 && (manual ? MANUAL.includes(f.tiebreak[i - 1]) : true);
    const nextOk = i < f.tiebreak.length - 1 && (manual || !MANUAL.includes(f.tiebreak[i + 1]));
    return h('div', { class: 'row tb-row' },
      h('span', { class: 'num', style: { width: '24px', fontWeight: 700 } }, i + 1),
      h('span', null, TIEBREAK_LABEL[k]),
      manual ? h('span', { class: 'tag' }, '本部で入力') : null,
      h('span', { class: 'spacer' }),
      fixed ? h('span', { class: 'muted small' }, '固定') : [
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '上へ', disabled: !prevOk, onclick: () => swap(i - 1, i) }, '↑'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '下へ', disabled: !nextOk, onclick: () => swap(i, i + 1) }, '↓'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '判定順から外す', onclick: () => { f.tiebreak = f.tiebreak.filter((x) => x !== k); redraw(); } }, '×')]);
  });
  return h('div', null,
    h('div', { class: 'stack' }, rows),
    addable.length ? h('div', { class: 'row', style: { marginTop: '8px' } },
      h('select', { style: { width: 'auto' }, 'aria-label': '判定を追加', onchange: (e) => { if (e.target.value) { f.tiebreak.push(e.target.value); tidy(); redraw(); } } },
        h('option', { value: '' }, '＋ 判定を追加…'), addable.map((k) => h('option', { value: k }, TIEBREAK_LABEL[k])))) : null,
    h('div', { class: 'tb-manual' },
      h('div', { class: 'small', style: { fontWeight: 700 } }, '計算で決まらないときの決め方（入れるかどうかを選べます）'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: has('janken'), onchange: (e) => toggle('janken', e.target.checked) }), '代表者によるじゃんけん'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: has('lottery'), onchange: (e) => toggle('lottery', e.target.checked) }), '抽選'),
      h('p', { class: 'muted small', style: { margin: '4px 0 0' } }, 'どちらも、全試合が終わって並んだときに本部で結果を入力します。両方入れた場合は上にある方で決めます。どちらも入れない場合は、最後に本部で決めた順位を入力します。')),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { f.tiebreak = ['points', 'gd', 'gf', 'h2h', ...f.tiebreak.filter((k) => MANUAL.includes(k))]; redraw(); } }, '総合成績優先にする'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { f.tiebreak = ['points', 'h2h', 'gd', 'gf', ...f.tiebreak.filter((k) => MANUAL.includes(k))]; redraw(); } }, '当該対戦優先にする')));
}

// ---------- 複数日の設定 ----------

function periodText(t) {
  if (t.end_date && t.end_date > t.date) return `${formatDate(t.date)} 〜 ${formatDate(t.end_date).replace(/^\d+年/, '')}`;
  return formatDate(t.date);
}

// 大会の開催期間の日付（最大4日）
function tournamentDays(t) {
  if (!t.date) return [];
  const out = [t.date];
  if (t.end_date && t.end_date > t.date) {
    for (let i = 1; i < 4; i++) {
      const d = addDays(t.date, i);
      if (d > t.end_date) break;
      out.push(d);
    }
  }
  return out;
}

// 「◯日目はどこまで」の選択肢（形式とチーム数から作る）
function dayBreakOptions(f, cat) {
  const hasLeague = f.format !== 'knockout';
  const hasKo = f.format !== 'league';
  const sizes = estimateGroupSizes(f, cat);
  const mx = Math.max(...Object.values(sizes));
  const R = hasLeague ? (mx % 2 ? mx : mx - 1) : 0;
  // 決勝の段：トーナメントは何回戦あるか、リーグ戦の段は何節あるか
  let koDepth = 0;
  const leagues = [];
  if (hasKo) {
    if (f.format === 'knockout') koDepth = Math.ceil(Math.log2(Math.max(2, cat.teams.length)));
    else {
      const plan = f.knockoutPlan || { type: 'top', k: 2 };
      for (const b of expandPlanPreview(plan, mx)) {
        let n = 0;
        for (let r = b.from; r <= b.to; r++) for (const v of Object.values(sizes)) if (v >= r) n++;
        if (n < 2) continue;
        if (b.format === 'league') leagues.push({ name: b.name, rounds: n % 2 ? n : n - 1 });
        else koDepth = Math.max(koDepth, Math.ceil(Math.log2(n)));
      }
    }
  }
  const T = Math.max(koDepth, ...leagues.map((l) => l.rounds));
  const opts = [];
  for (let r = 1; r <= R; r++) {
    if (r === R && !hasKo) break;
    opts.push([`L${r}`, r === R ? `リーグ戦の最後（第${r}節）まで` : `リーグ第${r}節まで`]);
  }
  for (let i = 0; i < T - 1; i++) {
    const parts = [];
    if (i < koDepth - 1) { const d = koDepth - 1 - i; parts.push(`トーナメントの${d === 1 ? '準決勝' : d === 2 ? '準々決勝' : `${i + 1}回戦`}`); }
    for (const l of leagues) if (i < l.rounds - 1) parts.push(`${l.name}第${i + 1}節`);
    if (parts.length) opts.push([`K${i}`, `${parts.join('・')}まで`]);
  }
  return opts;
}

function addDays(date, n) {
  if (!date) return '';
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayPanel(f, cat, t, redraw) {
  const all = tournamentDays(t);
  // このカテゴリが試合をする日（未設定なら、これまでの設定か大会の全日程）
  let picked = (f.dayDates || []).filter((d) => all.includes(d));
  if (!picked.length) {
    const legacy = [t.date, ...(f.extraDays || []).map((x) => x.date)].slice(0, f.dayCount || 1).filter((d) => all.includes(d));
    picked = legacy.length ? legacy : all.slice(0, 1);
  }
  picked = [...new Set(picked)].sort();
  f.dayDates = picked;
  f.dayCount = Math.max(1, picked.length);
  const n = f.dayCount;

  const opts = dayBreakOptions(f, cat);
  const keys = opts.map(([k]) => k);
  f.extraDays = Array.from({ length: n - 1 }, (_, i) => ({
    date: picked[i + 1],
    startTime: f.extraDays && f.extraDays[i] && f.extraDays[i].startTime != null ? f.extraDays[i].startTime : f.startTime,
    intervalMinutes: f.extraDays && f.extraDays[i] && f.extraDays[i].intervalMinutes != null ? f.extraDays[i].intervalMinutes : null,
  }));
  f.dayBreaks = Array.from({ length: n - 1 }, (_, i) => {
    const cur = f.dayBreaks && f.dayBreaks[i];
    if (cur && (keys.includes(cur) || /^T\d+$/.test(cur))) return cur; // 'T900' = 15:00 までに終わる試合まで
    const leagueEnd = keys.filter((k) => k[0] === 'L').at(-1);
    if (n === 2 && f.format === 'league_knockout' && leagueEnd) return leagueEnd;
    return keys[Math.min(keys.length - 1, Math.max(0, Math.round(((i + 1) * keys.length) / n) - 1))] || '';
  });
  for (let i = 1; i < f.dayBreaks.length; i++) {
    if (/^T/.test(f.dayBreaks[i]) || /^T/.test(f.dayBreaks[i - 1])) continue;
    const prev = keys.indexOf(f.dayBreaks[i - 1]);
    if (keys.indexOf(f.dayBreaks[i]) <= prev && keys[prev + 1] && !(f._touched || {})[i]) f.dayBreaks[i] = keys[prev + 1];
  }
  // 節・段で区切る日どうしの順番だけを確かめる（時刻で区切る日は順番の確認の対象外）
  const order = f.dayBreaks.filter((k) => !/^T/.test(k)).map((k) => keys.indexOf(k));
  const bad = order.some((x, i) => x < 0 || (i > 0 && x <= order[i - 1]));
  const tooFew = keys.length < n - 1;

  const toggle = (date, on) => {
    const next = on ? [...picked, date] : picked.filter((d) => d !== date);
    if (!next.length) return toast('少なくとも1日は選んでください', true);
    f.dayDates = [...new Set(next)].sort();
    f.dayCount = f.dayDates.length;
    redraw();
  };
  const md = (date) => { const d = new Date(`${date}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()}（${'日月火水木金土'[d.getDay()]}）`; };

  if (all.length <= 1) {
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '6px' } }, '開催日'),
      h('p', { class: 'muted small', style: { margin: 0 } }, all.length ? `${formatDate(all[0])}の1日開催です。複数日に分けるときは、左の「大会情報を編集」で終了日を設定してください。` : '大会情報で開始日と終了日を設定してください。'));
  }

  return h('section', { class: 'panel' },
    h('h2', { style: { marginBottom: '4px' } }, '開催日'),
    h('p', { class: 'muted small', style: { marginTop: 0 } }, `大会の期間（${all.length}日間）のうち、このカテゴリが試合をする日を選んでください。`),
    h('div', { class: 'day-picks' }, all.map((date) => h('label', { class: `day-pick${picked.includes(date) ? ' on' : ''}` },
      h('input', { type: 'checkbox', checked: picked.includes(date), onchange: (e) => toggle(date, e.target.checked) }),
      h('span', null, md(date))))),
    n > 1 ? h('div', { class: 'stack', style: { marginTop: '14px' } }, picked.map((date, d) => h('div', { class: 'day-box' },
      h('div', { class: 'day-box-head' }, h('strong', null, `${d + 1}日目`), h('span', { class: 'muted small' }, formatDate(date))),
      d === 0 ? h('p', { class: 'muted small', style: { margin: '0 0 4px' } }, '第1試合の開始は「基本」の設定を使います') : h('div', { class: 'grid-form' },
        h('label', { class: 'field' }, h('span', null, '第1試合の開始'), h('input', { type: 'time', value: toHHMM(f.extraDays[d - 1].startTime), oninput: (e) => { if (e.target.value) f.extraDays[d - 1].startTime = fromHHMM(e.target.value); } })),
        h('label', { class: 'field' }, h('span', null, '試合間隔（分）'), h('input', { type: 'number', min: 0, max: 120, inputmode: 'numeric',
          value: f.extraDays[d - 1].intervalMinutes ?? '', placeholder: `1日目と同じ（${f.intervalMinutes}分）`,
          oninput: (e) => { f.extraDays[d - 1].intervalMinutes = e.target.value === '' ? null : Number(e.target.value); } }))),
      d < n - 1 && opts.length ? h('div', { class: 'grid-form', style: { marginTop: '8px' } },
        h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, `${d + 1}日目はどこまで`),
          h('select', { onchange: (e) => {
            // 「時刻で区切る」を選んだら、終了時刻は15:00から（前に入れていた時刻があればそれ）
            f.dayBreaks[d] = e.target.value === 'T' ? (/^T\d+$/.test(f.dayBreaks[d]) ? f.dayBreaks[d] : 'T900') : e.target.value;
            f._touched = { ...(f._touched || {}), [d]: true }; redraw();
          } },
            opts.map(([k, l]) => h('option', { value: k, selected: f.dayBreaks[d] === k }, l)),
            h('option', { value: 'T', selected: /^T/.test(f.dayBreaks[d] || '') }, '時刻で区切る（終了時刻を指定）'))),
        /^T\d+$/.test(f.dayBreaks[d] || '') ? h('label', { class: 'field' }, h('span', null, `${d + 1}日目の終了時刻`),
          h('input', { type: 'time', value: toHHMM(Number(f.dayBreaks[d].slice(1))), oninput: (e) => { if (e.target.value) f.dayBreaks[d] = `T${fromHHMM(e.target.value)}`; } })) : null,
        /^T\d+$/.test(f.dayBreaks[d] || '') ? h('p', { class: 'muted small', style: { margin: 0, gridColumn: '1 / -1' } },
          `この時刻までに終わる試合を${d + 1}日目に入れ、残りの試合は${d + 2}日目に回します（節の途中で区切れることもあります）。`) : null) : null))) : null,
    tooFew && n > 1 ? h('p', { class: 'notice error', style: { marginTop: '12px' } }, `いまの形式とチーム数では、${n}日に分けるだけの区切りがありません。試合をする日を減らしてください。`) : null,
    bad && !tooFew && n > 1 ? h('p', { class: 'notice error', style: { marginTop: '12px' } }, '区切りは、1日目 → 2日目 … の順に後ろの段階になるように選んでください。') : null,
    h('p', { class: 'muted small' }, '開催日や区切りを変えたときは「組み分け・日程」で日程を作り直してください。'));
}

// 大会運営者の運営画面（パソコン・タブレット）：担当の大会を選んで、大会の画面（運営者向け）を開く
async function operatorDesk(root, path, navigate) {
  const m = path.match(/^\/admin\/t\/([^/?#]+)/);
  if (m) return tournamentView(root, m[1], navigate);
  let list = [];
  try { list = (await api('GET', '/api/score/tournaments')).tournaments || []; } catch (e) { return mount(root, adminHeader('大会運営', navigate), h('p', { class: 'empty' }, e.message)); }
  const ready = list.filter((t) => t.ready !== false);
  if (ready.length === 1 && ready.length === list.length) return navigate(`/admin/t/${ready[0].id}`);
  const dupOf = nameCounts(list);
  mount(root, adminHeader('大会運営', navigate), h('main', { class: 'wrap wide' },
    h('h2', { class: 'op-title' }, '担当の大会'),
    list.length ? agendaList(list, (t) => tourCard(t, { onOpen: () => navigate(`/admin/t/${t.id}`), dup: dupOf(t) > 1,
      extra: t.pending ? h('span', { class: 'tag alert' }, `承認待ち ${t.pending}`) : null }))
      : h('p', { class: 'empty' }, '担当の大会がありません')));
}

// ログイン中の管理者（全体管理者 / 地域管理者）
let ME = null;
// 運営者モード：全体管理者・地域管理者が、大会運営者と同じ画面（当日の運営画面）で使う。権限は管理者のまま（画面だけ切り替える）
let OP_MODE = false;
const canOpMode = () => ME && (ME.role === 'super' || ME.role === 'region');
const setOpMode = (on) => {
  store.set('admin:opMode', !!on);
  const m = location.pathname.match(/^\/admin\/t\/[^/?#]+/);
  location.href = m ? m[0] : '/admin';
};
const isSuperUser = () => ME && ME.role === 'super' && !OP_MODE;
const isViewer = () => ME && ME.role === 'viewer'; // 閲覧専用（設定の確認だけ。変更はできない）
const isOp = () => ME && (ME.role === 'operator' || OP_MODE); // 大会運営者（パソコン・タブレットの運営画面）。運営者モードの管理者も含む

// デモの運営モード：画面の一番上に「デモ（変更は保存されません）」の帯を出す
function demoBanner() {
  if (document.getElementById('demoBar')) return;
  const bar = h('div', { id: 'demoBar', class: 'demo-bar', role: 'note' },
    h('b', null, 'デモの運営モード'),
    h('span', null, '画面は自由に触れますが、変更は保存されません。'),
    h('a', { href: '/demo', target: '_blank', rel: 'noopener' }, '保護者の画面'),
    h('button', { type: 'button', class: 'demo-end', onclick: async () => { await api('POST', '/api/admin/logout').catch(() => {}); location.href = '/'; } }, 'デモを終わる'));
  document.body.prepend(bar);
}

export async function admin(root, path, navigate) {
  let me;
  try { me = await api('GET', '/api/admin/me'); } catch (e) { return mount(root, h('p', { class: 'empty' }, e.message)); }
  // 販売用：メールのリンク（?login=…）から開いたとき
  const qs = new URLSearchParams(location.search);
  if (qs.get('invite')) return inviteView(root, qs.get('invite'), me, () => { history.replaceState(null, '', '/admin'); location.href = '/admin'; });
  if (qs.get('login')) return magicView(root, qs.get('login'), () => { history.replaceState(null, '', '/admin'); admin(root, '/admin', navigate); });
  if (!me.admin) return loginView(root, () => admin(root, path, navigate));
  ME = me.user;
  SALES = !!me.sales;
  if (ME.demo) demoBanner();
  PLAN = me.plan || null;
  // 支払い画面から戻ったとき：反映（Stripe からの通知）を少し待つ
  if (new URLSearchParams(location.search).get('billing') === 'done') {
    history.replaceState(null, '', location.pathname);
    if (PLAN && PLAN.key !== 'paid') {
      toast('お申し込みありがとうございます。有料プランへの切り替えを確認しています…');
      for (let i = 0; i < 8 && PLAN.key !== 'paid'; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        try { PLAN = (await api('GET', '/api/admin/me')).plan || PLAN; } catch { /* 次の回で */ }
      }
    }
    toast(PLAN && PLAN.key === 'paid' ? '有料プランになりました。ありがとうございます！' : 'お支払いを受け付けました。反映まで数分かかることがあります。少したってから画面を開き直してください');
  }
  window.__ycRole = ME.role;
  // スコア管理者は、結果の承認だけを行う専用画面へ
  OP_MODE = canOpMode() && store.get('admin:opMode', false) === true;
  const opLike = ME.role === 'operator' || OP_MODE;
  if (opLike && !store.get('op:mobile', false) && window.matchMedia('(min-width: 900px)').matches) return operatorDesk(root, path, navigate);
  if (ME.role === 'scorer' || opLike) return (await import('./web-score.js')).scoreApp(root, OP_MODE ? { ...ME, role: 'operator', realRole: ME.role } : ME);
  if (path.startsWith('/admin/scorers')) return isViewer() ? navigate('/admin') : scorersView(root, navigate);
  if (path.startsWith('/admin/accounts')) return isSuperUser() ? accountsView(root, navigate) : navigate('/admin');
  if (path.startsWith('/admin/masters')) return mastersView(root, navigate);
  if (path.startsWith('/admin/issuer')) return isViewer() ? navigate('/admin') : issuerView(root, navigate);
  const m = path.match(/^\/admin\/t\/([^/]+)/);
  if (m) return tournamentView(root, m[1], navigate);
  return listView(root, navigate);
}

// ---------- 領収書の発行元 ----------
async function issuerView(root, navigate) {
  const box = h('div');
  mount(root, adminHeader('領収書の発行元', navigate, true), h('main', { class: 'wrap wide', style: { marginTop: '16px' } }, box));
  const { issuerForm } = await import('./web-fee.js');
  issuerForm(box);
}

// ---------- バックアップ ----------

// 今日の日時（ファイル名用）
const stampNow = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
function saveJson(data, fileName) {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function downloadBackup(path, fileName) {
  const data = await run(() => api('GET', path));
  if (!data) return;
  saveJson(data, fileName);
  toast(`バックアップを保存しました（大会 ${data.tournaments.length}件）`);
}

// バックアップのファイルから、大会を新しい大会として追加する
function openRestore(navigate) {
  const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  input.onchange = async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { toast('ファイルを読み込めませんでした。バックアップのファイル（.json）を選んでください', true); return; }
    if (!data || data.format !== 'infinex-backup' || !Array.isArray(data.tournaments) || !data.tournaments.length) { toast('INFINEXのバックアップのファイルではありません', true); return; }
    const list = data.tournaments;
    const f = { idx: 0, name: `${list[0].tournament.name}（復元）` };
    const created = data.created_at ? new Date(data.created_at).toLocaleString('ja-JP') : '';
    const body = h('div');
    const draw = () => mount(body, h('div', { class: 'grid-form' },
        h('p', { class: 'muted small', style: { margin: 0, gridColumn: '1 / -1' } }, `バックアップの作成日時：${created}`, h('br'),
          '選んだ大会を、新しい大会（準備中）として追加します。今ある大会は変更されません。閲覧ページのURLとPINは新しくなります。'),
        list.length > 1 ? h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, `復元する大会（${list.length}件）`),
          h('select', { onchange: (e) => { f.idx = Number(e.target.value); f.name = `${list[f.idx].tournament.name}（復元）`; draw(); } },
            list.map((b, i) => h('option', { value: i, selected: i === f.idx }, `${b.tournament.name}（${b.tournament.date || '日付なし'}・カテゴリ${b.categories.length}・チーム${b.teams.length}）`)))) : null,
        h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, '復元後の大会名'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('p', { class: 'small', style: { margin: 0, gridColumn: '1 / -1' } }, (() => { const b = list[f.idx]; return `カテゴリ ${b.categories.length}件・チーム ${b.teams.length}件・試合 ${b.matches.length}件（結果を含む）`; })())));
    draw();
    modal({
      title: 'バックアップから復元',
      content: body,
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '新しい大会として追加', kind: 'btn-primary', onClick: async () => {
        const r = await run(() => api('POST', '/api/admin/restore', { bundle: list[f.idx], name: f.name.trim() }), '復元しました');
        if (!r) return true;
        navigate(`/admin/t/${r.id}`);
      } }],
    });
  };
  document.body.append(input);
  input.click();
}

// マニュアルの一覧（権限に合わせて並べる）
function openManuals() {
  const keys = isSuperUser() ? ['organizer', 'fees', 'superadmin', 'scorer', 'parents']
    : isViewer() ? ['organizer', 'parents'] : ['organizer', 'fees', 'scorer', 'parents'];
  modal({
    title: '利用マニュアル（PDF）',
    content: h('div', { class: 'manual-list' }, keys.map((k) => h('a', { href: MANUALS[k].href, target: '_blank', rel: 'noopener' },
      h('strong', null, '📖 ', MANUALS[k].title), h('small', null, MANUALS[k].desc))),
      h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, '大会運営者・スコア管理者・保護者のマニュアルは、それぞれの方に案内するときにもお使いください。')),
    actions: [{ label: '閉じる', kind: 'btn-ghost' }],
  });
}

// 紹介ページ（/lp/）の「使ってみたい」の数（全体管理者だけ）
async function openLpInterest() {
  let r;
  try { r = await api('GET', '/api/admin/lp-interest'); } catch (e) { toast(e.message, true); return; }
  modal({ title: '紹介ページの反応', content: h('div', { class: 'stack' },
    h('p', { style: { margin: 0 } }, '紹介ページ（', h('a', { href: '/lp/', target: '_blank', rel: 'noopener' }, '/lp/'), '）で「使ってみたい」が押された数です。名前や連絡先は集めていません。'),
    h('div', { class: 'row', style: { gap: '24px' } },
      h('div', null, h('div', { class: 'muted small' }, 'これまで'), h('b', { style: { fontSize: '28px' } }, `${r.total}件`)),
      h('div', null, h('div', { class: 'muted small' }, 'この7日間'), h('b', { style: { fontSize: '28px' } }, `${r.week}件`))),
    r.scenes.length ? h('ul', { style: { margin: 0, paddingLeft: '20px' } }, r.scenes.map((x) => h('li', null, `${x.scene || '（選ばずに押した）'}：${x.n}件`))) : null),
    actions: [{ label: '閉じる', kind: 'btn-primary', onClick: () => false }] });
}

function adminHeader(title, navigate, back, status) {
  // ボタンが多いとき（大会の画面など）は、幅が足りなければ［メニュー］にまとめる（大会名を隠さないように）
  const many = !OP_MODE && !isOp() && (!!back || (ME && ME.role === 'super'));
  return h('header', { class: `site-head no-print${many ? ' many' : ''}` }, h('div', { class: 'wrap wide' },
    back ? h('a', { href: '/admin', onclick: async (e) => { e.preventDefault(); if (window.__leaveGuard && !(await window.__leaveGuard())) return; window.__leaveGuard = null; navigate('/admin'); } }, '←', h('span', { class: 'hide-sm' }, ' 大会一覧')) : null,
    h('h1', { style: { marginLeft: back ? '8px' : 0 } }, title),
    status ? stateBadge(status, true) : null,
    h('span', { class: 'spacer' }),
    ME ? h('span', { class: `me-chip${OP_MODE ? ' op-mode' : ''}`, title: `ログインID：${ME.login_id}` }, OP_MODE ? '運営者モード' : ME.role === 'super' ? SUPER() : isOp() ? '大会運営者' : ME.region || '地域管理者', h('small', null, ME.id === 'root' ? `ID：${ME.login_id}` : ME.name)) : null,
    headHelp(),
    ...headActions([
      canOpMode() ? (OP_MODE ? { label: '管理者モードに戻る', cls: 'btn btn-sm btn-primary', onClick: () => setOpMode(false) }
        : { label: '運営者モードへ', onClick: () => setOpMode(true) }) : null,
      isSuperUser() ? { label: SALES ? '団体・契約・招待' : 'アカウント管理', onClick: () => navigate('/admin/accounts') } : null,
      ME && !isViewer() && !isOp() ? { label: 'アカウント追加', onClick: () => navigate('/admin/scorers') } : null,
      ME && !isOp() ? { label: 'チームマスタ', onClick: () => navigate('/admin/masters') } : null,
      ME && !isOp() && !isViewer() ? { label: '発行元（領収書）', onClick: () => navigate('/admin/issuer') } : null,
      isSuperUser() ? { label: '紹介ページの反応', onClick: openLpInterest } : null,
      isOp() ? { label: '使い方', href: MANUALS.scorer.href } : ME ? { label: 'マニュアル', onClick: openManuals } : null,
      isOp() ? { label: 'スマホ表示', onClick: () => { store.set('op:mobile', true); location.href = '/admin'; } } : null,
      ME && ME.id !== 'root' && !emailUser() ? { label: 'パスワード変更', onClick: changePassword } : null,
      { label: 'ログアウト', onClick: async () => { const r = await api('POST', '/api/admin/logout'); location.href = r.demo ? '/' : '/admin'; } },
    ], ME && emailUser() ? `ログイン中：${ME.name}（${ME.login_id}）` : ME ? `ログイン中：${OP_MODE ? '運営者モード・' : ''}${ME.role === 'super' ? SUPER() : ME.role === 'operator' ? '大会運営者' : ME.region || '地域管理者'}（${ME.id === 'root' ? ME.login_id : ME.name}）` : '')));
}

// 販売用：メールでログインする団体のアカウント（パスワードは持たない）
let SALES = false;
// 呼び方：販売用では「システム管理者」（INFINITYは「全体管理者」のまま）
const SUPER = () => (SALES ? 'システム管理者' : '全体管理者');
// 販売用：有料プランの申し込み（Stripe の支払い画面へ）と、契約・お支払いの画面
function goCheckout() {
  modal({
    title: '有料プラン（月額1,000円・税込）',
    content: h('div', { class: 'stack' },
      h('ul', { class: 'small', style: { margin: 0, paddingLeft: '1.2em' } },
        h('li', null, '大会を20個まで作れます。チーム数は通常の上限まで登録できます。'),
        h('li', null, '1か月ごとに自動で更新されます。「契約・お支払い」からいつでも解約でき、支払い済みの期間の終わりまで使えます。'),
        h('li', null, '解約して期間が終わると、作成済みの大会は見ることと削除だけができます（保護者向けのページはそのまま見られます）。')),
      h('p', { class: 'legal-links small', style: { margin: 0 } }, h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, '利用規約'), h('a', { href: '/legal', target: '_blank', rel: 'noopener' }, '特定商取引法に基づく表記'))),
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '同意して支払いへ進む', kind: 'btn-primary', onClick: async () => {
      const r = await run(() => api('POST', '/api/billing/checkout'));
      if (r && r.url) { location.href = r.url; return true; }
      return true;
    } }],
  });
}
async function goPortal() {
  const r = await run(() => api('POST', '/api/billing/portal'));
  if (r && r.url) location.href = r.url;
}
const ymd = (iso) => (iso ? formatDate(String(iso).slice(0, 10)) : '');
let PLAN = null; // 販売用：団体の料金プラン（{ key, label, tournaments, maxTournaments, maxTeams }）
// 販売用は「1つの大会＝1カテゴリ」（全体管理者は対象外）
const oneCategory = () => true; // 1つの大会にカテゴリ（学年）は1つ（INFINITY用・販売用とも）
const emailUser = () => !!(SALES && ME && ME.role === 'region' && String(ME.login_id || '').includes('@'));

function changePassword() {
  const f = { current: '', next: '', again: '' };
  const inp = (k, label, ac) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'password', autocomplete: ac, oninput: (e) => { f[k] = e.target.value; } }));
  modal({
    title: 'パスワードを変更',
    content: h('div', { class: 'stack' }, inp('current', '今のパスワード', 'current-password'), inp('next', '新しいパスワード（10文字以上）', 'new-password'), inp('again', '新しいパスワード（確認）', 'new-password'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '変更すると、ほかの端末ではログアウトされます。')),
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '変更する', kind: 'btn-primary', onClick: async () => {
      if (f.next !== f.again) { toast('新しいパスワードが一致しません', true); return true; }
      return (await run(() => api('POST', '/api/admin/password', { current: f.current, next: f.next }), 'パスワードを変更しました')) ? undefined : true;
    } }],
  });
}

// ---------- ログイン ----------

// 販売用：招待リンクを開いた画面（有料プランと同じ内容を無料で使える）
async function inviteView(root, token, me, onDone) {
  const head = h('header', { class: 'site-head' }, h('div', { class: 'wrap' }, h('h1', null, '大会運営')));
  const box = h('div', { class: 'wrap stack', style: { marginTop: '24px', maxWidth: '440px' } });
  mount(root, head, box);
  try { await api('POST', '/api/auth/invite/check', { token }); } catch (ex) {
    return mount(box, h('p', { class: 'notice error' }, ex.message), h('a', { class: 'btn btn-block', href: '/admin' }, 'ログイン画面へ'));
  }
  const err = h('p', { class: 'notice error', hidden: true });
  const accept = async (payload) => {
    try { await api('POST', '/api/auth/invite/accept', { token, ...payload }); toast('招待プランでご利用いただけるようになりました'); onDone(); }
    catch (ex) { err.hidden = false; err.textContent = ex.message; }
  };
  const intro = [h('h2', { style: { margin: 0 } }, 'INFINEX 大会運営へのご招待'),
    h('p', { style: { margin: 0 } }, '有料プランと同じ内容（大会20件・チーム数は通常の上限まで）を、無料でお使いいただけます。'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'この招待リンクは1回だけ使えます（発行から24時間）。')];
  if (me && me.admin) {
    const u = me.user;
    if (u.role !== 'region') return mount(box, ...intro, h('p', { class: 'notice' }, '招待リンクは団体のアカウントで使います。いったんログアウトしてから、もう一度このリンクを開いてください。'));
    return mount(box, ...intro, h('p', { style: { margin: 0 } }, h('b', null, u.name), ` （${u.login_id}）で招待を使います。`), err,
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => accept({}) }, 'このアカウントで招待を使う'));
  }
  const f = { name: '', email: '', agree: false };
  mount(box, ...intro,
    h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); if (!f.agree) { err.hidden = false; err.textContent = '利用規約とプライバシーポリシーへの同意にチェックを入れてください'; return; } accept({ name: f.name, email: f.email, agree: true }); } },
      h('label', { class: 'field' }, h('span', null, '団体名（チーム名・クラブ名）'), h('input', { type: 'text', autocomplete: 'organization', placeholder: '例: さくらFC', oninput: (e) => { f.name = e.target.value.trim(); } })),
      h('label', { class: 'field' }, h('span', null, 'メールアドレス'), h('input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', placeholder: 'example@mail.com', oninput: (e) => { f.email = e.target.value.trim(); } })),
      h('label', { class: 'check agree-check' }, h('input', { type: 'checkbox', onchange: (e) => { f.agree = e.target.checked; } }),
        h('span', null, h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, '利用規約'), 'と', h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'プライバシーポリシー'), 'に同意します')),
      err,
      h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, '登録して始める'),
      h('p', { class: 'muted small', style: { margin: 0 } }, 'パスワードは不要です。次からは、このメールアドレスに届くリンクでログインします。すでに登録済みの方は、先にログインしてからこのリンクを開いてください。')));
}

// 販売用：システム管理者の登録状況（無料・有料・招待の団体数など）
const PRICE_PLAN_LABEL = { free: '無料', paid: '有料', invited: '招待', ended: '契約終了' };
async function opsSummary(navigate, compact) {
  let d;
  try { d = await api('GET', '/api/admin/ops/summary'); } catch (e) { return h('p', { class: 'notice error' }, e.message); }
  const tile = (label, v, sub, cls = '') => h('div', { class: `ops-tile ${cls}` }, h('span', null, label), h('strong', null, v), sub ? h('small', null, sub) : null);
  const fmt = (iso) => (iso ? formatDate(String(iso).slice(0, 10)) : '—');
  return h('section', { class: 'ops' },
    h('div', { class: 'ops-tiles' },
      tile('登録団体', `${d.count.total}`, `今月の新規 ${d.newThisMonth}`),
      tile('無料', `${d.count.free}`, null, 'free'),
      tile('有料', `${d.count.paid}`, `月額 ${d.monthly.toLocaleString('ja-JP')}円`, 'paid'),
      tile('招待', `${d.count.invited}`, null, 'invited'),
      tile('契約終了', `${d.count.ended}`, d.count.stopped ? `停止中 ${d.count.stopped}` : null, 'ended'),
      tile('大会', `${d.tournaments.total}`, `公開・開催中 ${d.tournaments.active}`)),
    compact ? h('div', { class: 'row', style: { marginTop: '10px', gap: '8px' } },
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => navigate('/admin/accounts') }, '団体・契約と招待リンク'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => navigate('/admin/masters') }, 'チームマスタ（全団体）'))
      : h('div', null,
        h('h3', { class: 'group-title' }, '最近登録した団体'),
        d.recent.length ? h('div', { class: 'ops-recent' }, d.recent.map((u) => h('div', { class: `ops-row${u.active ? '' : ' off'}` },
          h('span', { class: `ops-plan p-${u.plan}` }, PRICE_PLAN_LABEL[u.plan] || u.plan),
          h('b', null, u.name), h('span', { class: 'muted small' }, u.login_id),
          h('span', { class: 'muted small' }, `登録 ${fmt(u.created_at)}・最終ログイン ${fmt(u.last_login_at)}・大会 ${u.tournaments}件${u.cancel_at ? `・${fmt(u.cancel_at)}で終了予定` : ''}`)))) : h('p', { class: 'muted' }, 'まだ登録はありません。')));
}

// 販売用：団体（登録者）の削除。大会・チームマスタ・発行したアカウントもすべて消える（元に戻せない）
async function deleteOrg(u, onDone) {
  const d = await run(() => api('GET', `/api/admin/orgs/${u.id}`));
  if (!d) return;
  const f = { confirm: '', cancel: false };
  modal({
    title: `${d.org.name}を削除します`,
    content: h('div', { class: 'stack' },
      h('div', { class: 'notice error' },
        h('strong', null, 'この団体のデータはすべて削除され、元に戻せません'),
        h('ul', { style: { margin: '6px 0 0', paddingLeft: '1.2em' } },
          h('li', null, `大会 ${d.tournaments}件（試合結果・保護者向けのページ・URLとQRコードを含む）`),
          h('li', null, `チームマスタ ${d.masters}件`),
          h('li', null, `発行した大会運営者・スコア管理者 ${d.staff}人`),
          h('li', null, 'ログイン用のアカウント（', d.org.login_id, '）'))),
      d.subscription ? h('label', { class: 'check', style: { alignItems: 'flex-start' } }, h('input', { type: 'checkbox', onchange: (e) => { f.cancel = e.target.checked; } }),
        h('span', null, h('b', null, '有料プランの契約中です。'), 'Stripe の契約もすぐに解約します（日割りの返金はありません）。')) : null,
      h('label', { class: 'field' }, h('span', null, `確認のため、団体名「${d.org.name}」を入力してください`), h('input', { type: 'text', oninput: (e) => { f.confirm = e.target.value; } })),
      h('p', { class: 'muted small', style: { margin: 0 } }, '一時的に使えなくするだけなら、「停止」を使ってください（データは残ります）。')),
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '完全に削除する', kind: 'btn-danger', onClick: async () => {
      if (f.confirm.trim() !== d.org.name) { toast('団体名が一致しません', true); return true; }
      if (d.subscription && !f.cancel) { toast('契約の解約にチェックを入れてください', true); return true; }
      const r = await run(() => api('POST', `/api/admin/orgs/${u.id}/delete`, { confirm: f.confirm.trim(), cancelSubscription: f.cancel }));
      if (!r) return true;
      toast(`削除しました（大会${r.tournaments}件${r.canceled ? '・契約を解約' : ''}）`);
      onDone();
    } }],
  });
}

// 販売用：招待リンク（24時間・1人だけ。登録した団体は有料プランと同じ内容を無料で使える）
async function invitesPanel() {
  const box = h('section', { class: 'panel' });
  const draw = async () => {
    let d;
    try { d = await api('GET', '/api/admin/invites'); } catch (e) { return mount(box, h('p', { class: 'notice error' }, e.message)); }
    const fmt = (iso) => (iso ? new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
    const state = (x) => (x.revoked ? ['取消し', ''] : x.used_at ? ['使用済み', 'done'] : x.expires_at < d.now ? ['期限切れ', ''] : ['未使用', 'alert']);
    const note = h('input', { type: 'text', placeholder: 'メモ（例：〇〇FC 山田さん）', maxlength: 100 });
    mount(box,
      h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, '招待リンク'), h('span', { class: 'spacer' })),
      h('p', { class: 'muted small' }, '1つのリンクは1人だけ、発行から24時間使えます。登録した団体は「招待プラン」になり、有料プランと同じ内容を無料で使えます（期限なし。プランはこの画面で変更できます）。'),
      h('div', { class: 'row', style: { gap: '8px' } }, note,
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async () => {
          const r = await run(() => api('POST', '/api/admin/invites', { note: note.value }));
          if (!r) return;
          const text = `INFINEX 大会運営へのご招待です。\n有料プランと同じ内容を無料でお使いいただけます。\n\n次のリンクから登録してください（24時間・1回限り）。\n${r.link}`;
          modal({ title: '招待リンクを発行しました', content: h('div', { class: 'stack' }, h('pre', { class: 'issued' }, text), h('p', { class: 'muted small', style: { margin: 0 } }, 'このリンクは今だけ表示されます。閉じる前にコピーして送ってください。')),
            actions: [{ label: '閉じる', kind: 'btn-ghost' }, { label: '案内文をコピー', kind: 'btn-primary', onClick: async () => { await copyText(text); toast('コピーしました'); return true; } }] });
          draw();
        } }, '＋ 招待リンクを発行')),
      d.invites.length ? h('div', { class: 'ops-recent', style: { marginTop: '12px' } }, d.invites.map((x) => {
        const [lab, cls] = state(x);
        return h('div', { class: 'ops-row' },
          h('span', { class: `tag ${cls}` }, lab), h('b', null, x.note || '（メモなし）'),
          h('span', { class: 'muted small' }, `発行 ${fmt(x.created_at)}${x.used_at ? `・${x.user_name || x.used_email} が使用（${fmt(x.used_at)}）` : ''}`),
          !x.used_at && !x.revoked && x.expires_at >= d.now ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => { if (await run(() => api('DELETE', `/api/admin/invites/${x.id}`), '取り消しました')) draw(); } }, '取消し') : null);
      })) : h('p', { class: 'muted' }, 'まだ発行していません。'));
  };
  draw();
  return box;
}

// 販売用：メールのリンクを開いた画面。ボタンを押してログイン（メールソフトの先読みでリンクが使われないように）
function magicView(root, token, onDone) {
  const err = h('p', { class: 'notice error', hidden: true });
  const btn = h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
    btn.disabled = true; btn.textContent = 'ログインしています…';
    try {
      const r = await api('POST', '/api/auth/verify', { token });
      if (r.created) toast('登録が完了しました。ようこそ！');
      onDone();
    } catch (ex) {
      err.hidden = false; err.textContent = ex.message;
      btn.style.display = 'none'; again.style.display = '';
    }
  } }, 'ログインする');
  const again = h('a', { class: 'btn btn-block', href: '/admin', style: { display: 'none' } }, 'ログイン画面へ');
  mount(root,
    h('header', { class: 'site-head' }, h('div', { class: 'wrap' }, h('h1', null, '大会運営'))),
    h('div', { class: 'wrap stack', style: { marginTop: '32px', maxWidth: '420px' } },
      h('p', { style: { margin: 0 } }, 'メールのリンクを確認しました。下のボタンを押すとログインします。'), err, btn, again));
  btn.focus();
}

// 販売用：メールアドレスでログイン・新規登録
function salesLoginView(root, onDone, conf) {
  const qs = new URLSearchParams(location.search);
  const st = { mode: qs.get('signup') && conf.signupOpen ? 'signup' : 'login', email: '', name: '', sent: false, agree: false };
  try { st.email = localStorage.getItem('yc:email') || ''; } catch { /* 無視 */ }
  const box = h('div', { class: 'wrap stack', style: { marginTop: '24px', maxWidth: '420px' } });
  let timer = null;
  const draw = () => {
    clearInterval(timer);
    if (st.sent) {
      let left = 60;
      const resend = h('button', { class: 'btn', type: 'button', disabled: true, onclick: () => send() });
      const tick = () => { resend.disabled = left > 0; resend.textContent = left > 0 ? `もう一度送る（${left}秒後）` : 'もう一度送る'; left -= 1; if (left < 0) clearInterval(timer); };
      tick(); timer = setInterval(tick, 1000);
      return mount(box, h('div', { class: 'mail-sent', role: 'status' },
        h('div', { class: 'ms-icon', 'aria-hidden': 'true' }, '✓'),
        h('b', { class: 'ms-title' }, 'メールを送りました'),
        h('div', { class: 'ms-to' }, st.email),
        h('p', { class: 'small', style: { margin: 0 } }, st.mode === 'signup' ? 'メールのボタンを押すと登録が完了し、ログインします。' : 'メールのボタンを押すとログインします。', ' リンクは30分間有効です。'),
        h('p', { class: 'small muted', style: { margin: 0 } }, '数分たっても届かないときは、迷惑メールフォルダもご確認ください。'),
        st.debugLink ? h('p', { class: 'small' }, h('a', { href: st.debugLink }, '（確認用）リンクを開く')) : null,
        h('div', { class: 'ms-actions' }, resend, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { st.sent = false; draw(); } }, 'アドレスを変更'))));
    }
    const err = h('p', { class: 'notice error', hidden: true });
    const email = h('input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', spellcheck: 'false', value: st.email, placeholder: 'example@mail.com', oninput: (e) => { st.email = e.target.value.trim(); } });
    const name = h('input', { type: 'text', autocomplete: 'organization', value: st.name, placeholder: '例: さくらFC', oninput: (e) => { st.name = e.target.value.trim(); } });
    const tab = (m, label) => h('button', { type: 'button', 'aria-pressed': String(st.mode === m), onclick: () => { st.mode = m; draw(); } }, label);
    const signup = st.mode === 'signup';
    mount(box,
      h('div', { class: 'login-seg', role: 'group' }, tab('login', 'ログイン'), tab('signup', '新規登録')),
      signup && !conf.signupOpen
        ? h('p', { class: 'notice' }, '新規登録の受付は、まもなく始まります。もうしばらくお待ちください。')
        : h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); send(err); } },
          signup ? h('label', { class: 'field' }, h('span', null, '団体名（チーム名・クラブ名）'), name) : null,
          h('label', { class: 'field' }, h('span', null, 'メールアドレス'), email),
          signup ? h('label', { class: 'check agree-check' }, h('input', { type: 'checkbox', checked: st.agree, onchange: (e) => { st.agree = e.target.checked; } }),
            h('span', null, h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, '利用規約'), 'と', h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'プライバシーポリシー'), 'に同意します')) : null,
          err,
          h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, signup ? '登録用のメールを送る' : 'ログイン用のメールを送る'),
          h('p', { class: 'muted small', style: { margin: 0 } }, signup
            ? 'パスワードは不要です。届いたメールのボタンを押すと登録が完了します。'
            : 'パスワードは不要です。届いたメールのボタンを押すとログインできます。')),
      h('p', { class: 'legal-links small' }, h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, '利用規約'), h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'プライバシーポリシー'), h('a', { href: '/legal', target: '_blank', rel: 'noopener' }, '特定商取引法に基づく表記')),
      h('details', { class: 'login-staff' },
        h('summary', null, 'IDとパスワードでログイン（大会運営者・スコア管理者）'),
        passwordForm(onDone)));
    (signup && !st.name ? name : email).focus?.();
  };
  const send = async (err) => {
    try {
      if (st.mode === 'signup' && !st.agree) throw new Error('利用規約とプライバシーポリシーへの同意にチェックを入れてください');
      const r = await api('POST', '/api/auth/request', { email: st.email, name: st.name, mode: st.mode, agree: st.mode === 'signup' ? st.agree : undefined });
      try { localStorage.setItem('yc:email', st.email); } catch { /* 無視 */ }
      st.sent = true; st.debugLink = r.debugLink || '';
      draw();
    } catch (ex) {
      if (err) { err.hidden = false; err.textContent = ex.message; } else toast(ex.message, true);
    }
  };
  mount(root, h('header', { class: 'site-head' }, h('div', { class: 'wrap' }, h('h1', null, '大会運営'))), box);
  draw();
}

async function loginView(root, onDone) {
  let conf = {};
  try { conf = await api('GET', '/api/auth/config'); } catch { /* 取れないときは従来の画面 */ }
  if (conf.sales) return salesLoginView(root, onDone, conf);
  passwordLoginView(root, onDone);
}

// IDとパスワードのログイン欄（販売用では大会運営者・スコア管理者・全体管理者が使う）
function passwordForm(onDone) {
  let last = '';
  try { last = localStorage.getItem('yc:loginId') || ''; } catch { /* 使えない環境では記憶しない */ }
  const id = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', value: last });
  const pw = h('input', { type: 'password', autocomplete: 'current-password' });
  const err = h('p', { class: 'notice error', hidden: true });
  return h('form', { class: 'stack', style: { marginTop: '12px' }, onsubmit: async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/admin/login', { login_id: id.value.trim(), password: pw.value });
      try { localStorage.setItem('yc:loginId', id.value.trim()); } catch { /* 無視 */ }
      onDone();
    } catch (ex) { err.hidden = false; err.textContent = ex.message; }
  } },
  h('label', { class: 'field' }, h('span', null, 'ログインID'), id),
  h('label', { class: 'field' }, h('span', null, 'パスワード'), pw), err,
  h('button', { class: 'btn btn-block', type: 'submit' }, 'ログイン'),
  h('p', { class: 'muted small', style: { margin: 0 } }, 'IDとパスワードは、大会の管理者から発行されます。'));
}

function passwordLoginView(root, onDone) {
  let last = '';
  try { last = localStorage.getItem('yc:loginId') || ''; } catch { /* 使えない環境では記憶しない */ }
  const id = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', value: last, placeholder: '例: shizuoka' });
  const pw = h('input', { type: 'password', autocomplete: 'current-password' });
  const err = h('p', { class: 'notice error', hidden: true });
  mount(root,
    h('header', { class: 'site-head' }, h('div', { class: 'wrap' }, h('h1', null, '大会運営'))),
    h('form', { class: 'wrap stack', style: { marginTop: '32px', maxWidth: '420px' }, onsubmit: async (e) => {
      e.preventDefault();
      try {
        await api('POST', '/api/admin/login', { login_id: id.value.trim(), password: pw.value });
        try { localStorage.setItem('yc:loginId', id.value.trim()); } catch { /* 無視 */ }
        onDone();
      } catch (ex) { err.hidden = false; err.textContent = ex.message; }
    } },
    h('label', { class: 'field' }, h('span', null, 'ログインID'), id),
    h('label', { class: 'field' }, h('span', null, 'パスワード'), pw), err,
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'ログイン'),
    h('p', { class: 'muted small', style: { margin: 0 } }, 'IDとパスワードは全体管理者から発行されます。わからない場合は全体管理者にお問い合わせください。'),
    h('p', { class: 'manual-row', style: { margin: 0 } }, manualLink('organizer', '大会管理者マニュアル'), manualLink('scorer', '大会運営者・スコア管理者マニュアル'))));
  (last ? pw : id).focus();
}

// ---------- スコア管理者（全体管理者・地域管理者が発行） ----------

// ===== 都道府県の選択（47都道府県＋その他は自由入力） =====
function prefPicker(value, onChange) {
  const other = value && !PREFS.includes(value);
  const txt = h('input', { type: 'text', value: other ? value : '', placeholder: '例: オーストラリア', hidden: !other, 'aria-label': '都道府県（その他）', oninput: (e) => onChange(e.target.value.trim()) });
  const sel = h('select', { 'aria-label': '都道府県', onchange: (e) => {
    const v = e.target.value;
    txt.hidden = v !== '__other';
    if (v === '__other') { txt.focus(); onChange(txt.value.trim()); } else onChange(v);
  } }, h('option', { value: '', selected: !value }, '（なし）'), PREFS.map((p) => h('option', { value: p, selected: value === p }, p)),
  h('option', { value: '__other', selected: other }, 'その他（入力）'));
  return h('div', { class: 'pref-pick' }, sel, txt);
}
const masterLogo = (m, size = 32) => (m.has_logo ? h('img', { class: 'tm-logo', src: `/api/admin/team-master/${m.id}/logo?v=${encodeURIComponent(m.logo_v || '')}`, alt: '', width: size, height: size, loading: 'lazy' })
  : h('span', { class: 'tm-logo tm-nologo', style: { width: `${size}px`, height: `${size}px` } }));
const prefText = (p) => (p ? `（${p}）` : '');

// ===== チームマスタ：全国で1つ。登録したチームを次回以降の大会で使い回す =====
async function mastersView(root, navigate) {
  let data;
  try { data = await api('GET', '/api/admin/team-master'); } catch (e) { return mount(root, adminHeader('チームマスタ', navigate, true), h('p', { class: 'empty' }, e.message)); }
  const st = { q: store.get('tm:q', ''), pref: store.get('tm:pref', ''), limit: 120 };
  const listBox = h('div');
  const canAdd = !isViewer();
  const reloadView = () => mastersView(root, navigate);
  const draw = () => {
    const q = st.q.normalize('NFKC').toLowerCase();
    const hits = data.masters.filter((m) => (!st.pref || (m.prefecture || '') === st.pref)
      && (!q || `${m.name} ${m.short_name || ''} ${m.prefecture || ''}`.normalize('NFKC').toLowerCase().includes(q)));
    mount(listBox,
      h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, `${hits.length}チーム${hits.length !== data.masters.length ? `（全${data.masters.length}チーム中）` : ''}`),
      hits.length ? h('div', { class: 'li-list' }, hits.slice(0, st.limit).map((m) => h('div', { class: 'li' },
        masterLogo(m, 36),
        h('div', { class: 'li-main' },
          h('strong', { class: 'li-name' }, m.name),
          h('span', { class: 'li-sub' },
            m.prefecture ? h('span', { class: 'tag' }, m.prefecture) : h('span', { class: 'tag muted' }, '都道府県なし'),
            h('span', { class: 'muted' }, [m.short_name ? `略称：${m.short_name}` : '', `登録：${m.owner || '—'}`, m.uses ? `${m.uses}大会で使用` : ''].filter(Boolean).join('　')))),
        h('div', { class: 'li-acts' },
          m.can_edit ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editMaster(m) }, '編集') : null,
          m.can_edit ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => mergeMaster(m) }, '統合') : null,
          m.can_edit ? null : h('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'クラブのサイト（Wix）でチームの写真を結び付けるときに使う番号です', onclick: () => copyText(String(m.id)) }, '番号コピー'),
          m.can_edit ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
            if (!(await confirmDialog(`${m.name}をマスタから削除します`, 'これまでの大会のチームはそのまま残ります。次回からの照らし合わせに出なくなります。', '削除する', true))) return;
            if (await run(() => api('DELETE', `/api/admin/team-master/${m.id}`), '削除しました')) reloadView();
          } }, '削除') : null))))
        : h('p', { class: 'empty' }, data.masters.length ? '条件に合うチームがありません' : 'まだチームがありません。大会の「チーム」で参加チームを登録すると、ここに貯まっていきます。'),
      hits.length > st.limit ? h('button', { class: 'btn btn-block', type: 'button', style: { marginTop: '10px' }, onclick: () => { st.limit += 300; draw(); } }, `さらに表示（残り${hits.length - st.limit}チーム）`) : null);
  };
  const editMaster = (m) => {
    const f = { name: m ? m.name : '', short_name: m ? m.short_name || '' : '', prefecture: m ? m.prefecture || '' : '' };
    const img = h('div');
    let logoChanged = false, logo = null;
    const drawImg = () => mount(img, logoChanged ? (logo ? h('img', { src: logo, alt: '', width: 48, height: 48, style: { objectFit: 'contain' } }) : h('span', { class: 'muted small' }, 'ロゴなし'))
      : m && m.has_logo ? masterLogo(m, 48) : h('span', { class: 'muted small' }, 'ロゴなし'),
      (logoChanged ? logo : m && m.has_logo) ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { logoChanged = true; logo = null; drawImg(); } }, 'ロゴを外す') : null);
    drawImg();
    modal({
      title: m ? 'マスタのチームを編集' : 'マスタにチームを追加',
      content: h('div', { class: 'stack' },
        h('label', { class: 'field' }, h('span', null, 'チーム名（クラブ名。A・Bは付けない）'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, '略称'), h('input', { type: 'text', value: f.short_name, placeholder: '順位表などで名前が長いときに使います', oninput: (e) => { f.short_name = e.target.value; } })),
          h('label', { class: 'field tm-pref' }, h('span', null, '都道府県'), prefPicker(f.prefecture, (v) => { f.prefecture = v; }))),
        h('div', { class: 'row', style: { alignItems: 'center' } }, h('span', { class: 'small', style: { fontWeight: 700 } }, 'ロゴ'), img),
        h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', 'aria-label': 'チームロゴの画像', onchange: async (e) => {
          const v = await chooseTeamLogo(e);
          if (v) { logoChanged = true; logo = v; drawImg(); }
        } }),
        m && m.uses ? h('p', { class: 'muted small', style: { margin: 0 } }, 'ここで変えても、これまでの大会の表示は変わりません。次に登録する大会から使われます。') : null,
        m ? h('div', { class: 'row', style: { alignItems: 'center', gap: '8px' } },
          h('span', { class: 'muted small' }, 'クラブのサイト（Wix）でチームの写真を結び付けるときの番号'),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => copyText(String(m.id)) }, '番号をコピー')) : null),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
        const payload = { ...f, ...(logoChanged ? { logo } : {}) };
        const ok = m ? await run(() => api('PATCH', `/api/admin/team-master/${m.id}`, payload), '保存しました') : await run(() => api('POST', '/api/admin/team-master', payload), '追加しました');
        if (!ok) return true;
        reloadView();
      } }],
    });
  };
  const mergeMaster = (m) => {
    let into = null, q = '';
    const box = h('div', { class: 'tm-pick' });
    const drawPick = () => {
      const k = q.normalize('NFKC').toLowerCase();
      const c = data.masters.filter((x) => x.id !== m.id && (!k || `${x.name} ${x.short_name || ''}`.normalize('NFKC').toLowerCase().includes(k))).slice(0, 30);
      mount(box, c.map((x) => h('label', { class: 'tm-row tm-choice' }, h('input', { type: 'radio', name: 'tm-into', checked: into === x.id, onchange: () => { into = x.id; } }),
        masterLogo(x, 28), h('div', { class: 'tm-main' }, h('strong', null, x.name + prefText(x.prefecture)), h('small', { class: 'muted' }, `登録：${x.owner || '—'}`)))));
    };
    drawPick();
    modal({
      title: `${m.name}${prefText(m.prefecture)}を統合`,
      content: h('div', { class: 'stack' },
        h('p', { style: { margin: 0 } }, '同じチームが二重に登録されているときに使います。残すチームを選ぶと、このチームはマスタから消え、残すチームにまとまります（ロゴなどが空なら、このチームのものを引き継ぎます）。これまでの大会の表示は変わりません。'),
        h('input', { type: 'search', placeholder: '残すチームを検索', oninput: (e) => { q = e.target.value; drawPick(); } }), box),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '統合する', kind: 'btn-primary', onClick: async () => {
        if (!into) { toast('残すチームを選んでください', true); return true; }
        if (!(await run(() => api('POST', `/api/admin/team-master/${m.id}/merge`, { into }), '統合しました'))) return true;
        reloadView();
      } }],
    });
  };
  const prefs = [...new Set(data.masters.map((m) => m.prefecture || ''))].filter(Boolean).sort((a, b) => (PREFS.indexOf(a) + 1 || 99) - (PREFS.indexOf(b) + 1 || 99));
  mount(root, adminHeader('チームマスタ', navigate, true), h('main', { class: 'wrap wide' },
    h('section', { class: 'panel' },
      h('div', { class: 'row', style: { alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' } },
        h('div', { style: { flex: '1 1 320px' } }, h('h2', { style: { margin: '0 0 4px' } }, 'チームマスタ'),
          h('p', { class: 'muted small', style: { margin: 0 } }, SALES && !isSuperUser()
            ? 'あなたの団体のチームの一覧です（ほかの団体からは見えません）。大会の「チーム」で参加チーム一覧を貼り付けると、ここと照らし合わせて名前・都道府県・ロゴを自動で入れます。'
            : '全国で共通のチームの一覧です。大会の「チーム」で参加チーム一覧を貼り付けると、ここと照らし合わせて名前・都道府県・ロゴを自動で入れます。追加は全体管理者と地域管理者、変更・削除は全体管理者と登録した地域の管理者ができます。')),
        canAdd ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => editMaster(null) }, '＋ チームを追加') : null,
        data.canImport ? h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!(await confirmDialog('これまでの大会のチームからマスタを作ります', 'これまでに登録したすべての大会のチームを読み取って、マスタに無いチームを追加します。「さくらFC（静岡）」のような名前は、名前と都道府県に分けて登録します。大会のチームのデータは変わりません。何度押しても、同じチームは増えません。', '作る'))) return;
          const r = await run(() => api('POST', '/api/admin/team-master/import'));
          if (r) { toast(r.added ? `${r.added}チームをマスタに追加しました` : '追加するチームはありませんでした（すでにマスタにあります）'); reloadView(); }
        } }, 'これまでの大会のチームから作る') : null),
      h('div', { class: 'row', style: { margin: '14px 0 10px', flexWrap: 'wrap', gap: '8px' } },
        h('input', { type: 'search', value: st.q, placeholder: 'チーム名で検索', style: { flex: '1 1 220px' }, oninput: (e) => { st.q = e.target.value; store.set('tm:q', st.q); st.limit = 120; draw(); } }),
        h('select', { 'aria-label': '都道府県で絞り込む', onchange: (e) => { st.pref = e.target.value; store.set('tm:pref', st.pref); st.limit = 120; draw(); } },
          h('option', { value: '' }, 'すべての都道府県'), prefs.map((p) => h('option', { value: p, selected: st.pref === p }, p)))),
      listBox)));
  draw();
}

async function scorersView(root, navigate) {
  const [{ scorers }, { tournaments }] = await Promise.all([api('GET', '/api/admin/scorers'), api('GET', '/api/admin/tournaments')]);
  // 担当の大会の名前には、カテゴリ（U9・U10など）と日付を添える（同じ名前の大会を取り違えないように）
  const agesOf = (t) => (t.categories || []).map((c) => c.name);
  const tName = Object.fromEntries(tournaments.map((t) => [t.id, `${agesOf(t).length ? `【${agesOf(t).join('・')}】` : ''}${t.name}${t.date ? `（${formatDate(t.date)}）` : ''}`]));
  const fmt = (iso) => (iso ? formatDate(iso.slice(0, 10)) : '未ログイン');
  const scopeNames = (sc) => sc.scope.map((id) => tName[id] || (sc.scope_names || {})[id] || '（削除された大会）');
  // 担当の表示：すべてなら「すべての大会」、多いときは件数だけ出して、押すと一覧が開く
  const scopeView = (sc) => {
    if (!sc.scope || !sc.scope.length) return h('div', { class: 'acc-name' }, '担当：', h('b', null, 'すべての大会'));
    const names = scopeNames(sc);
    if (names.length <= 2) return h('div', { class: 'acc-name' }, `担当：${names.join('、')}`);
    const out = tournaments.filter((t) => !sc.scope.includes(t.id)).map((t) => tName[t.id]);
    return h('details', { class: 'acc-scope' }, h('summary', null, '担当：', h('b', null, `${names.length}大会`),
      out.length && out.length <= 3 ? h('span', null, `（担当外：${out.join('、')}）`) : null, h('span', { class: 'muted' }, '　押すと一覧')),
      h('ul', null, names.map((n) => h('li', null, n))));
  };
  const reload = () => scorersView(root, navigate);
  // 担当する大会：最初はすべてにチェックが入っている。外したい大会だけチェックを外す。
  // すべてにチェックが入っているときは「すべての大会」（これから作る大会も担当）として保存する
  const allIds = tournaments.map((t) => t.id);
  const scopePicker = (f) => {
    const box = h('div', { class: 'scope-pick' });
    let q = '';
    let showDone = false;
    const draw = () => {
      const on = new Set(f.tournament_ids);
      const allOn = allIds.every((id) => on.has(id));
      const k = q.normalize('NFKC').toLowerCase();
      const hit = (t) => !k || `${t.name} ${(t.categories || []).map((c) => c.name).join(' ')}`.normalize('NFKC').toLowerCase().includes(k);
      const sorted = sortByState(tournaments).filter(hit);
      const active = sorted.filter((t) => t.status !== 'finished');
      const done = sorted.filter((t) => t.status === 'finished');
      const row = (t) => h('label', { class: `scope-row${on.has(t.id) ? ' is-on' : ''}` },
        h('input', { type: 'checkbox', checked: on.has(t.id), onchange: (e) => {
          f.tournament_ids = e.target.checked ? [...new Set([...f.tournament_ids, t.id])] : f.tournament_ids.filter((x) => x !== t.id); draw();
        } }),
        h('span', { class: 'scope-main' },
          h('span', { class: 'scope-name' }, catBadges(t.categories, { size: 'sm', fallbackName: t.name }), h('b', null, t.name)),
          h('span', { class: 'scope-meta' }, stateBadge(t.status), t.date ? formatDate(t.date) : '日付未定')));
      mount(box,
        h('div', { class: 'scope-top' },
          h('div', null, h('b', null, '担当する大会'),
            h('div', { class: 'muted small' }, allOn ? 'すべての大会を担当します（これから作る大会も含みます）。担当させない大会はチェックを外してください。' : `${on.size}大会を担当します。チェックを入れた大会だけ操作できます。`)),
          h('div', { class: 'row', style: { gap: '4px', flex: 'none' } },
            allOn ? null : h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { f.tournament_ids = [...allIds]; draw(); } }, 'すべてにチェック'),
            on.size ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.tournament_ids = []; draw(); } }, 'すべて外す') : null)),
        tournaments.length > 8 ? h('input', { type: 'search', placeholder: '大会名・カテゴリで探す', value: q, 'aria-label': '大会を探す', oninput: (e) => { q = e.target.value; const c = e.target.selectionStart; draw(); const el = box.querySelector('input[type=search]'); if (el) { el.focus(); el.setSelectionRange(c, c); } } }) : null,
        tournaments.length ? h('div', { class: 'scope-list' },
          active.map(row),
          done.length ? h('button', { class: 'link-btn scope-more', type: 'button', onclick: () => { showDone = !showDone; draw(); } }, showDone ? `終了した大会を隠す（${done.length}）` : `終了した大会を表示（${done.length}）`) : null,
          showDone || k ? done.map(row) : null,
          !active.length && !done.length ? h('p', { class: 'muted small', style: { margin: '6px' } }, '見つかりません') : null)
          : h('p', { class: 'muted small' }, '大会がまだありません'),
        f.others && f.others.length ? h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, `ほかの管理者が割り当てた大会（そのまま残ります）：${f.others.join('、')}`) : null);
    };
    draw();
    return box;
  };
  // 保存する担当：すべてにチェックなら「すべての大会」（空）
  const scopeToSave = (f) => (allIds.length && allIds.every((id) => f.tournament_ids.includes(id)) && !(f.otherIds && f.otherIds.length)
    ? [] : [...f.tournament_ids, ...(f.otherIds || [])]);
  const ROLE = { scorer: 'スコア管理者', operator: '大会運営者' };
  const ROLE_DESC = {
    scorer: 'スコア（試合結果）の登録に特化した権限です。結果の入力ができます。確定済みの結果の修正や、設定・チーム・日程の変更はできません。',
    operator: 'スコアの登録・修正（確定済みの結果を含む）と、SNS画像（試合結果・結果一覧）の出力、忘れ物の登録ができます。大会の設定・組み合わせ・日程・時刻は変更できません。',
  };
  const issued = (loginId, pw, role = 'scorer') => {
    const text = `大会運営アプリの${ROLE[role]}アカウントです。\n${role === 'operator' ? 'スコアの登録・修正、SNS画像の出力、忘れ物の登録を行えます' : 'スコア（試合結果）の登録を行えます'}（スマートフォンで使えます）。\n\nログイン画面：${location.origin}/admin\nログインID：${loginId}\nパスワード：${pw}\n\nログイン後、右上の「パスワード変更」から変更してください。`;
    modal({ title: '発行しました', content: h('div', { class: 'stack' }, h('pre', { class: 'issued' }, text), h('p', { class: 'muted small', style: { margin: 0 } }, 'この画面を閉じるとパスワードは表示できません。')),
      actions: [{ label: '閉じる', kind: 'btn-ghost' }, { label: '案内文をコピー', kind: 'btn-primary', onClick: async () => { await copyText(text); toast('コピーしました'); return true; } }] });
  };
  const edit = (sc) => {
    const f = { login_id: '', name: sc ? sc.name : '', password: sc ? '' : genPassword(), tournament_ids: sc && sc.scope && sc.scope.length ? sc.scope.filter((x) => tName[x]) : [...allIds], others: sc ? (sc.scope || []).filter((x) => !tName[x] && (sc.scope_names || {})[x]).map((x) => sc.scope_names[x]) : [], otherIds: sc ? (sc.scope || []).filter((x) => !tName[x] && (sc.scope_names || {})[x]) : [], role: sc ? sc.role || 'scorer' : 'scorer' };
    const pw = h('input', { type: 'text', value: f.password, oninput: (e) => { f.password = e.target.value; } });
    const desc = h('p', { class: 'muted small', style: { margin: 0 } }, ROLE_DESC[f.role]);
    modal({
      title: sc ? `${ROLE[f.role]}を編集` : '大会運営者・スコア管理者を発行',
      content: h('div', { class: 'stack' },
        sc ? null : h('div', null, h('div', { class: 'small', style: { fontWeight: 700, color: 'var(--ink-2)' } }, '権限'),
          h('div', { class: 'chips' }, Object.entries(ROLE).map(([k, l]) => h('label', { class: 'check' },
            h('input', { type: 'radio', name: 'staff-role', checked: f.role === k, onchange: () => { f.role = k; desc.textContent = ROLE_DESC[k]; } }), l)))),
        sc ? null : h('label', { class: 'field' }, h('span', null, 'ログインID（半角英小文字・数字）'), h('input', { type: 'text', autocapitalize: 'none', placeholder: '例: shizuoka-score1', oninput: (e) => { f.login_id = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, '名前'), h('input', { type: 'text', value: f.name, placeholder: '例: 本部 結果担当 佐藤', oninput: (e) => { f.name = e.target.value; } })),
        sc ? null : h('div', null, h('label', { class: 'field' }, h('span', null, '初期パスワード（10文字以上）'), pw),
          h('button', { class: 'link-btn', type: 'button', onclick: () => { f.password = genPassword(); pw.value = f.password; } }, '別のパスワードを作る')),
        scopePicker(f),
        desc),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: sc ? '保存' : '発行する', kind: 'btn-primary', onClick: async () => {
        if (!f.tournament_ids.length && !(f.others && f.others.length)) { toast('担当する大会を1つ以上選んでください', true); return true; }
        const ids = scopeToSave(f);
        const res = sc ? await run(() => api('PATCH', `/api/admin/scorers/${sc.id}`, { name: f.name, tournament_ids: ids }), '保存しました')
          : await run(() => api('POST', '/api/admin/scorers', { ...f, tournament_ids: ids }));
        if (!res) return true;
        if (!sc) issued(f.login_id.trim().toLowerCase(), f.password, f.role);
        reload();
      } }],
    });
  };
  const reset = (sc) => {
    const f = { password: genPassword() };
    const pw = h('input', { type: 'text', value: f.password, oninput: (e) => { f.password = e.target.value; } });
    modal({ title: `${sc.name}のパスワードを再設定`, content: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', null, '新しいパスワード'), pw),
      h('p', { class: 'muted small', style: { margin: 0 } }, '再設定すると、この管理者はすべての端末でログアウトされます。')),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '再設定する', kind: 'btn-primary', onClick: async () => {
        if (!(await run(() => api('PATCH', `/api/admin/scorers/${sc.id}`, { password: f.password })))) return true;
        issued(sc.login_id, f.password, sc.role || 'scorer');
      } }] });
  };
  mount(root,
    adminHeader('大会運営者・スコア管理者', navigate, true),
    h('main', { class: 'wrap wide', style: { marginTop: '16px' } },
      h('section', { class: 'panel' },
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, '大会運営者・スコア管理者'), h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => edit(null) }, '＋ 大会運営者・スコア管理者を発行')),
        h('p', { class: 'muted small' }, '大会当日に本部の方へ渡すアカウントです。スマートフォンで、試合結果の登録などができます。'),
        // 販売用：団体ごとに発行できる数（停止中のアカウントも数に入る）
        SALES && !isSuperUser() ? h('p', { class: 'small staff-count' }, `発行数：大会運営者 ${scorers.filter((x) => x.role === 'operator').length} / 5人・スコア管理者 ${scorers.filter((x) => x.role !== 'operator').length} / 10人（停止中も数に入ります）`) : null,
        h('ul', { class: 'muted small', style: { margin: '0 0 10px', paddingLeft: '1.2em' } },
          h('li', null, h('b', null, 'スコア管理者：'), ROLE_DESC.scorer),
          h('li', null, h('b', null, '大会運営者：'), ROLE_DESC.operator)),
        scorers.length ? h('div', { class: 'acc-list' }, scorers.map((sc) => h('article', { class: `acc-card${sc.active ? '' : ' off'}` },
          h('div', { class: 'acc-head' },
            h('div', null,
              h('div', { class: 'acc-region' }, sc.name, h('span', { class: `tag${sc.role === 'operator' ? ' shared' : ''}` }, ROLE[sc.role] || 'スコア管理者'), sc.active ? null : h('span', { class: 'tag' }, '停止中')),
              h('div', { class: 'acc-name muted' }, `ID：${sc.login_id}${isSuperUser() ? `　発行：${sc.parent_region || sc.parent_name}` : ''}　最終ログイン：${fmt(sc.last_login_at)}`),
              scopeView(sc)),
            h('div', { class: 'row', style: { gap: '4px' } },
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => edit(sc) }, '編集'),
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => reset(sc) }, 'パスワード再設定'),
              h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
                if (await run(() => api('PATCH', `/api/admin/scorers/${sc.id}`, { active: !sc.active }), sc.active ? '停止しました' : '再開しました')) reload();
              } }, sc.active ? '停止' : '再開'),
              h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
                if (!(await confirmDialog(`${sc.name}を削除します`, 'このアカウントではログインできなくなります。', '削除する', true))) return;
                if (await run(() => api('DELETE', `/api/admin/scorers/${sc.id}`), '削除しました')) reload();
              } }, '削除')))))) : h('p', { class: 'muted' }, 'まだスコア管理者はいません。'))));
}

// ---------- アカウント管理（全体管理者） ----------

function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint32Array(12));
  return [...r].map((x) => chars[x % chars.length]).join('');
}

async function accountsView(root, navigate) {
  const r = await api('GET', '/api/admin/users');
  const fmt = (iso) => (iso ? formatDate(iso.slice(0, 10)) : '—');
  const stat = (label, v, strong) => h('div', { class: 'acc-stat' }, h('span', null, label), h(strong ? 'strong' : 'b', null, v));
  const totalYear = r.users.reduce((a, u) => a + u.this_year, 0) + (r.root.this_year || 0);
  const card = (u, isRoot) => h('article', { class: `acc-card${u.active === 0 ? ' off' : ''}` },
    h('div', { class: 'acc-head' },
      h('div', null,
        h('div', { class: 'acc-region' }, isRoot ? SUPER() : u.region || (r.sales ? '' : '（地域未設定）'), u.role === 'super' && !isRoot ? h('span', { class: 'tag done' }, SUPER()) : null, u.active === 0 ? h('span', { class: 'tag' }, '停止中') : null),
        h('div', { class: 'acc-name' }, `${u.name}　`, h('span', { class: 'muted small' }, `ID：${isRoot ? (ME.login_id || 'admin') : u.login_id}`))),
      isRoot ? null : h('div', { class: 'row', style: { gap: '4px' } },
        // 販売用：料金プラン（支払いの仕組みができるまでは、ここで手動で切り替える）
        r.sales && u.role === 'region' ? h('select', { class: 'plan-sel', 'aria-label': '料金プラン', onchange: async (e) => {
          if (await run(() => api('PATCH', `/api/admin/users/${u.id}`, { plan: e.target.value }), 'プランを変更しました')) accountsView(root, navigate);
        } }, [['free', '無料プラン'], ['paid', '有料プラン'], ['invited', '招待プラン'], ['ended', '契約終了（閲覧のみ）']].map(([v, l]) => h('option', { value: v, selected: (u.plan || 'free') === v }, l))) : null,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editUser(u) }, '編集'),
        u.login_id.includes('@') && r.sales ? null : h('button', { class: 'btn btn-sm', type: 'button', onclick: () => resetPassword(u) }, 'パスワード再設定'),
        r.sales && u.role === 'region' ? h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => deleteOrg(u, () => accountsView(root, navigate)) }, '削除') : null,
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          const stop = u.active !== 0;
          if (stop && !(await confirmDialog(`${u.name}を停止します`, 'ログインできなくなり、ログイン中の端末もすぐにログアウトされます。大会のデータはそのまま残り、閲覧ページも引き続き見られます。', '停止する', true))) return;
          if (await run(() => api('PATCH', `/api/admin/users/${u.id}`, { active: !stop }), stop ? '停止しました' : '再開しました')) accountsView(root, navigate);
        } }, u.active === 0 ? '再開' : '停止'))),
    h('div', { class: 'acc-stats' },
      stat(`${r.year}年の開催`, `${u.this_year}回`, true), stat('累計', `${u.total}回`), stat('公開・開催中', `${u.active_now}件`), stat('終了', `${u.finished}件`),
      stat('最終開催日', fmt(u.last_date)), stat('登録チーム', `${u.teams}`), isRoot ? null : stat('最終ログイン', u.last_login_at ? fmt(u.last_login_at) : '未ログイン')));

  const viewerCard = (u) => h('article', { class: `acc-card${u.active ? '' : ' off'}` },
    h('div', { class: 'acc-head' },
      h('div', null,
        h('div', { class: 'acc-region' }, u.name, h('span', { class: 'tag' }, '閲覧専用'), u.active === 0 ? h('span', { class: 'tag' }, '停止中') : null),
        h('div', { class: 'acc-name muted' }, `ID：${u.login_id}${u.region ? `　所属：${u.region}` : ''}　最終ログイン：${u.last_login_at ? fmt(u.last_login_at) : '未ログイン'}`)),
      h('div', { class: 'row', style: { gap: '4px' } },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editUser(u) }, '編集'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => resetPassword(u) }, 'パスワード再設定'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          if (await run(() => api('PATCH', `/api/admin/users/${u.id}`, { active: !u.active }), u.active ? '停止しました' : '再開しました')) accountsView(root, navigate);
        } }, u.active ? '停止' : '再開'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          if (!(await confirmDialog(`${u.name}を削除します`, 'このアカウントではログインできなくなります。', '削除する', true))) return;
          if (await run(() => api('DELETE', `/api/admin/users/${u.id}`), '削除しました')) accountsView(root, navigate);
        } }, '削除'))));

  const editUser = (u, presetRole) => {
    const f = { login_id: u ? u.login_id : '', name: u ? u.name : '', region: u ? u.region || '' : '', role: u ? u.role : presetRole || 'region', password: u ? '' : genPassword() };
    const pwInput = h('input', { type: 'text', value: f.password, oninput: (e) => { f.password = e.target.value; } });
    modal({
      title: u ? '管理者を編集' : f.role === 'viewer' ? '閲覧専用アカウントを発行' : '地域管理者を発行',
      content: h('div', { class: 'stack' },
        u ? null : h('label', { class: 'field' }, h('span', null, 'ログインID（半角英小文字・数字）'), h('input', { type: 'text', autocapitalize: 'none', placeholder: '例: shizuoka', oninput: (e) => { f.login_id = e.target.value; } })),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, f.role === 'viewer' ? '所属（任意）' : '地域名'), h('input', { type: 'text', value: f.region, placeholder: f.role === 'viewer' ? '例: 協会事務局' : '例: 静岡', oninput: (e) => { f.region = e.target.value; } })),
          h('label', { class: 'field' }, h('span', null, '担当者名'), h('input', { type: 'text', value: f.name, placeholder: '例: 山田 太郎', oninput: (e) => { f.name = e.target.value; } }))),
        h('label', { class: 'field' }, h('span', null, '権限'), h('select', { onchange: (e) => { f.role = e.target.value; } },
          h('option', { value: 'region', selected: f.role === 'region' }, '地域管理者（自分の大会だけ）'),
          h('option', { value: 'super', selected: f.role === 'super' }, `${SUPER()}（すべての大会とアカウント管理）`),
          h('option', { value: 'viewer', selected: f.role === 'viewer' }, '閲覧専用（すべての大会の設定を確認するだけ・変更はできない）'))),
        u ? null : h('div', null,
          h('label', { class: 'field' }, h('span', null, '初期パスワード（10文字以上）'), pwInput),
          h('button', { class: 'link-btn', type: 'button', onclick: () => { f.password = genPassword(); pwInput.value = f.password; } }, '別のパスワードを作る'),
          h('p', { class: 'muted small', style: { margin: '4px 0 0' } }, '発行後はパスワードを確認できません。このIDとパスワードを担当者にお伝えください（ログイン後に本人が変更できます）。'))),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: u ? '保存' : '発行する', kind: 'btn-primary', onClick: async () => {
        const res = u ? await run(() => api('PATCH', `/api/admin/users/${u.id}`, { name: f.name, region: f.region, role: f.role }), '保存しました')
          : await run(() => api('POST', '/api/admin/users', f));
        if (!res) return true;
        if (!u) showIssued(f);
        accountsView(root, navigate);
      } }],
    });
  };
  const showIssued = (f) => {
    const text = `大会運営アプリの管理者アカウントを発行しました。\n\nログイン画面：${location.origin}/admin\nログインID：${f.login_id.trim().toLowerCase()}\nパスワード：${f.password}\n\nログイン後、右上の「パスワード変更」から変更してください。`;
    modal({ title: '発行しました', content: h('div', { class: 'stack' }, h('pre', { class: 'issued' }, text), h('p', { class: 'muted small', style: { margin: 0 } }, 'この画面を閉じるとパスワードは表示できません。')),
      actions: [{ label: '閉じる', kind: 'btn-ghost' }, { label: '案内文をコピー', kind: 'btn-primary', onClick: async () => { await copyText(text); toast('コピーしました'); return true; } }] });
  };
  const resetPassword = (u) => {
    const f = { password: genPassword() };
    const pwInput = h('input', { type: 'text', value: f.password, oninput: (e) => { f.password = e.target.value; } });
    modal({
      title: `${u.name}のパスワードを再設定`,
      content: h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', null, '新しいパスワード'), pwInput),
        h('p', { class: 'muted small', style: { margin: 0 } }, '再設定すると、この管理者はすべての端末でログアウトされます。')),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '再設定する', kind: 'btn-primary', onClick: async () => {
        if (!(await run(() => api('PATCH', `/api/admin/users/${u.id}`, { password: f.password })))) return true;
        showIssued({ login_id: u.login_id, password: f.password });
      } }],
    });
  };

  if (r.sales) {
    // 販売用：団体はみずから登録する。ここでは登録状況・招待リンク・団体ごとのプランを見る
    const orgs = r.users.filter((u) => u.role === 'region');
    return mount(root,
      adminHeader('団体・契約', navigate, true),
      h('main', { class: 'wrap wide', style: { marginTop: '16px' } },
        await opsSummary(navigate, false),
        await invitesPanel(),
        h('h2', { class: 'group-title', style: { margin: '24px 0 8px' } }, `団体（${orgs.length}）`),
        orgs.length ? h('div', { class: 'acc-list' }, orgs.map((u) => card(u, false))) : h('p', { class: 'muted' }, 'まだ登録はありません。')));
  }
  mount(root,
    adminHeader('アカウント管理', navigate, true),
    h('main', { class: 'wrap wide' },
      h('section', { class: 'acc-summary' },
        h('div', null, h('span', null, '地域管理者'), h('strong', null, `${r.users.filter((u) => u.role === 'region').length}`)),
        h('div', null, h('span', null, `${r.year}年の開催（全体）`), h('strong', null, `${totalYear}回`)),
        h('div', null, h('span', null, '停止中'), h('strong', null, `${r.users.filter((u) => !u.active).length}`))),
      h('div', { class: 'row', style: { margin: '16px 0 8px' } }, h('h2', { class: 'group-title', style: { margin: 0 } }, '管理者と利用状況'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => editUser(null) }, '＋ 地域管理者を発行')),
      h('div', { class: 'acc-list' }, card(r.root, true), r.users.filter((u) => u.role !== 'viewer').map((u) => card(u, false))),
      r.users.some((u) => u.role !== 'viewer') ? null : h('p', { class: 'muted' }, 'まだ地域管理者はいません。「＋ 地域管理者を発行」から作成してください。'),
      // 閲覧専用アカウント：すべての大会の設定・日程・結果などを確認できるが、変更はできない
      h('div', { class: 'row', style: { margin: '24px 0 8px' } }, h('h2', { class: 'group-title', style: { margin: 0 } }, '閲覧専用アカウント'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editUser(null, 'viewer') }, '＋ 閲覧専用アカウントを発行')),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, 'すべての大会の設定・チーム・日程・結果・要項を、管理画面と同じ画面で確認できます（PDF・Excelの出力も可）。変更や、アカウント情報の表示はできません。'),
      r.users.some((u) => u.role === 'viewer') ? h('div', { class: 'acc-list' }, r.users.filter((u) => u.role === 'viewer').map((u) => viewerCard(u)))
        : h('p', { class: 'muted' }, 'まだ閲覧専用アカウントはありません。')));
}

// ---------- 大会一覧 ----------

let listFilter = 'all';
async function listView(root, navigate) {
  const all = (await api('GET', '/api/admin/tournaments')).tournaments;
  const salesSuper = SALES && isSuperUser();
  const opsBox = salesSuper ? await opsSummary(navigate, true) : null;
  const ownerKey = (t) => t.owner_id || 'root';
  const ownerLabel = (t) => (t.owner_id ? t.owner_region || t.owner_name || '地域管理者' : SUPER());
  const owners = [...new Map(all.map((t) => [ownerKey(t), ownerLabel(t)])).entries()];
  if (!owners.some(([k]) => k === listFilter)) listFilter = 'all';
  const tournaments = listFilter === 'all' ? all : all.filter((t) => ownerKey(t) === listFilter);

  const createDialog = () => {
    // 販売用：プランの上限に達しているときは、作り方の案内を出す
    if (PLAN && (PLAN.key === 'ended' || PLAN.tournaments >= PLAN.maxTournaments)) return planLimitDialog();
    // 作り方：かんたん（参加費・SNS画像・忘れ物・一般公開なし。カテゴリも一緒に作る）か、多機能（すべての機能）
    const f = { mode: 'simple' };
    const name = h('input', { type: 'text', placeholder: '例: 第5回 さくらカップ U10' });
    const date = h('input', { type: 'date', value: todayStr() });
    const end = h('input', { type: 'date', value: todayStr() });
    date.addEventListener('change', () => { if (!end.value || end.value < date.value) end.value = date.value; });
    const venue = h('input', { type: 'text', placeholder: '例: 市民グラウンド' });
    // カテゴリ（学年）はボタンから選ぶ（打ち間違い・表記ゆれを防ぐ）
    const catBox = h('div', { class: 'cat-pick', role: 'group', 'aria-label': 'カテゴリ（学年）' });
    const drawCats = () => mount(catBox, CATEGORY_NAMES.map((n) => h('button', { type: 'button', class: 'cat-pick-btn', style: `--age:${ageColor(n)}`,
      'aria-pressed': String(f.category === n), onclick: () => { f.category = n; drawCats(); } }, n)));
    drawCats();
    const catRow = h('div', { class: 'field' }, h('span', null, 'カテゴリ（学年）'), catBox);
    const modeBtn = (k, title, desc) => h('button', { class: 'mode-card', type: 'button', 'aria-pressed': String(f.mode === k), onclick: () => { f.mode = k; draw(); } },
      h('strong', null, title), h('span', null, desc));
    const modeBox = h('div', { class: 'mode-cards', role: 'group', 'aria-label': '大会の作り方' });
    const note = h('p', { class: 'muted small', style: { margin: 0 } });
    function draw() {
      mount(modeBox,
        modeBtn('simple', 'かんたん作成', 'チーム・日程・結果・保護者への共有・要項・スポンサーだけ。迷わず作れます'),
        modeBtn('full', '多機能で作成', '参加費・領収書、SNS画像、忘れ物、クラブのサイトへの一般公開も使えます'));
      catRow.style.display = f.mode === 'simple' ? '' : 'none';
      note.textContent = f.mode === 'simple' ? 'あとから大会の画面で「多機能にする」に切り替えられます（データはそのまま）。' : '作成したあと、カテゴリ（学年）を追加します。';
    }
    draw();
    modal({
      title: '大会を作成',
      content: h('div', { class: 'stack' },
        modeBox,
        h('label', { class: 'field' }, h('span', null, '大会名'), name),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, '開始日'), date),
          h('label', { class: 'field' }, h('span', null, '終了日（最大4日間）'), end)),
        h('label', { class: 'field' }, h('span', null, '会場'), venue),
        catRow, note),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '作成する', kind: 'btn-primary', onClick: async () => {
        const simple = f.mode === 'simple';
        if (simple && !f.category) { toast('カテゴリ（学年）を選んでください', true); return true; }
        const r = await run(() => api('POST', '/api/admin/tournaments', { name: name.value, date: date.value, end_date: end.value, venue: venue.value, mode: f.mode, category: simple ? f.category : undefined }));
        if (!r) return true;
        if (simple && r.category_id) {
          store.set(`a:${r.id}:cat`, r.category_id);
          store.set(`a:${r.id}:sub`, 'teams');
          navigate(`/admin/t/${r.id}`);
        } else navigate(`/admin/t/${r.id}?add=1`);
      } }],
    });
  };

  const planLimitDialog = () => {
    const ended = PLAN.key === 'ended';
    const one = own.length === 1 ? own[0] : null;
    modal({
      title: ended ? 'ご契約が終了しています' : `${PLAN.label}の大会数の上限です`,
      content: h('div', { class: 'stack' },
        h('p', { style: { margin: 0 } }, ended ? '今の大会は見ることだけできます。新しい大会を作るには、有料プランへのお申し込みが必要です。'
          : PLAN.key === 'free' ? '無料プランで作れる大会は1つまでです。次の大会は、次のどちらかの方法で作れます。'
            : `有料プランで作れる大会は${PLAN.maxTournaments}個までです。使い終わった大会を削除してから作成してください。`),
        !ended && PLAN.key === 'free' ? h('ul', { class: 'small', style: { margin: 0, paddingLeft: '1.2em' } },
          h('li', null, h('b', null, '今の大会をコピーして作る'), '：チームや設定を引き継げます。コピー後、元の大会は削除されます。'),
          h('li', null, h('b', null, '今の大会を削除して新しく作る'), '：大会の画面の「設定」から削除できます。')) : null,
        PLAN.key === 'free' && PLAN.billing ? h('p', { class: 'small', style: { margin: 0 } }, '有料プラン（月額1,000円）にすると、大会を20個まで作れて、チーム数の上限も増えます。') : null),
      actions: [{ label: '閉じる', kind: 'btn-ghost' },
        !['paid', 'invited'].includes(PLAN.key) && PLAN.billing ? { label: ended ? '有料プランを再開' : '有料プランにする', kind: one && !ended ? 'btn' : 'btn-primary', onClick: () => { goCheckout(); } } : null,
        !ended && PLAN.key === 'free' && one ? { label: '今の大会をコピーして作る', kind: 'btn-primary', onClick: () => { setTimeout(() => openCopyDialog(one, navigate), 0); } } : null].filter(Boolean),
    });
  };

  // カテゴリを開いたとき、いま必要な作業のタブを選んでおく
  const openCategory = (t, c) => {
    store.set(`a:${t.id}:cat`, c.id);
    store.set(`a:${t.id}:sub`, !c.team_count ? 'teams' : !c.match_count ? 'schedule' : 'results');
    navigate(`/admin/t/${t.id}`);
  };

  const catCard = (t, c) => {
    const pct = c.match_count ? Math.round((c.done_count / c.match_count) * 100) : 0;
    const step = !c.team_count ? 'チームを登録しましょう' : !c.match_count ? '組み分けと日程を作りましょう' : c.done_count === c.match_count ? 'すべての試合が確定' : `確定 ${c.done_count} / ${c.match_count} 試合`;
    return h('button', { class: 'cat-card', type: 'button', style: `--age:${ageColor(c.name)}`, onclick: () => openCategory(t, c) },
      h('div', { class: 'cat-top' }, h('strong', null, c.name),
        c.pending_count ? h('span', { class: 'tag alert' }, `仮登録 ${c.pending_count}`) : null),
      h('div', { class: 'cat-meta' }, `${c.team_count}チーム`, h('span', null, FORMAT_LABEL[c.format] || '')),
      c.match_count ? h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${pct}%` } })) : null,
      h('div', { class: `cat-step${!c.team_count || !c.match_count ? ' todo' : ''}` }, step));
  };

  const dupOf = nameCounts(all);
  const tCard = (t) => h('article', { class: `t-card s-${t.status}${dupOf(t) > 1 ? ' is-dup' : ''}` },
    h('a', { class: 't-head', href: `/admin/t/${t.id}`, onclick: (e) => { e.preventDefault(); navigate(`/admin/t/${t.id}`); } },
      t.logo ? h('img', { class: 't-logo', src: t.logo, alt: '' }) : h('span', { class: 't-logo ph' }, icon('ball')),
      h('div', { class: 't-title' },
        h('div', { class: 'row', style: { gap: '6px' } }, catBadges(t.categories, { size: 'md', fallbackName: t.name }), stateBadge(t.status),
          t.mode === 'simple' ? h('span', { class: 'tag mode-tag' }, 'かんたん') : null,
          isSuperUser() || isViewer() ? h('span', { class: 'tag owner' }, ownerLabel(t)) : null,
          t.shared ? h('span', { class: 'tag shared' }, '共有（閲覧・コピーのみ）') : null,
          isSuperUser() && t.shared_with ? h('span', { class: 'tag shared' }, t.shared_with === 'all' ? '地域管理者に共有中（全員）' : `地域管理者に共有中（${t.shared_with.length}人）`) : null),
        h('h2', null, t.name),
        dupOf(t) > 1 ? h('p', { class: 'tc-dup' }, '同じ名前の大会があります。カテゴリと日付で確かめてください') : null,
        h('div', { class: 't-meta' },
          t.date ? h('span', null, icon('calendar'), periodText(t)) : null,
          t.venue ? h('span', null, icon('pin'), t.venue) : null)),
      icon('chevron', 't-go')),
    h('div', { class: 'cat-grid' },
      t.categories.map((c) => catCard(t, c)),
      t.shared || isViewer() || (SALES && isSuperUser()) || (oneCategory() && t.categories.length) ? null : h('button', { class: 'cat-card cat-add', type: 'button', onclick: () => navigate(`/admin/t/${t.id}?add=1`) }, '＋ カテゴリを追加')),
    isViewer() || (SALES && isSuperUser()) ? null : h('div', { class: 't-actions' },
      h('button', { class: 'link-btn', type: 'button', onclick: () => openCopyDialog(t, navigate) }, icon('list'), 'この大会をコピー')));

  // 日付の順の一覧で使う、1行の大会（縦に長くならないように）。カテゴリは小さな札で、押すとそのカテゴリを開く
  const catChip = (t, c) => {
    const txt = !c.team_count ? 'チーム登録から' : !c.match_count ? '日程づくりから' : c.done_count === c.match_count ? '全試合確定' : `確定 ${c.done_count}/${c.match_count}`;
    const pct = c.match_count ? Math.round((c.done_count / c.match_count) * 100) : 0;
    return h('button', { class: `tl-cat${!c.team_count || !c.match_count ? ' todo' : ''}`, type: 'button', style: `--age:${ageColor(c.name)};--pct:${pct}%`,
      onclick: (e) => { e.stopPropagation(); openCategory(t, c); } },
      h('b', null, c.name), h('span', null, txt), c.pending_count ? h('em', null, `仮${c.pending_count}`) : null);
  };
  const tRow = (t) => h('article', { class: `tl-row s-${t.status}${dupOf(t) > 1 ? ' is-dup' : ''}`, onclick: () => navigate(`/admin/t/${t.id}`) },
    t.logo ? h('img', { class: 'tl-logo', src: t.logo, alt: '' }) : h('span', { class: 'tl-logo ph' }, icon('ball')),
    h('div', { class: 'tl-main' },
      h('div', { class: 'tl-top' }, stateBadge(t.status),
        t.mode === 'simple' ? h('span', { class: 'tag mode-tag' }, 'かんたん') : null,
        isSuperUser() || isViewer() ? h('span', { class: 'tag owner' }, ownerLabel(t)) : null,
        t.shared ? h('span', { class: 'tag shared' }, '共有') : null),
      h('a', { class: 'tl-name', href: `/admin/t/${t.id}`, onclick: (e) => { e.preventDefault(); e.stopPropagation(); navigate(`/admin/t/${t.id}`); } }, t.name),
      dupOf(t) > 1 ? h('span', { class: 'tc-dup' }, '同じ名前の大会があります') : null,
      t.venue ? h('span', { class: 'tl-meta' }, icon('pin'), t.venue) : null),
    h('div', { class: 'tl-cats' }, t.categories.map((c) => catChip(t, c)),
      t.shared || isViewer() || (SALES && isSuperUser()) || (oneCategory() && t.categories.length) ? null
        : h('button', { class: 'tl-cat add', type: 'button', onclick: (e) => { e.stopPropagation(); navigate(`/admin/t/${t.id}?add=1`); } }, '＋ カテゴリ')),
    isViewer() || (SALES && isSuperUser()) ? null : h('button', { class: 'tl-copy', type: 'button', title: 'この大会をコピー', 'aria-label': 'この大会をコピー',
      onclick: (e) => { e.stopPropagation(); openCopyDialog(t, navigate); } }, icon('list'), h('span', null, 'コピー')),
    icon('chevron', 'tl-go'));

  // 地域管理者：全体管理者から共有された大会は、自分の大会とは分けて表示する
  const sharedList = tournaments.filter((t) => t.shared);
  const own = tournaments.filter((t) => !t.shared);
  // 日付の順に、日付の見出しを付けて並べる（agendaList）
  mount(root,
    adminHeader('大会運営', navigate, false),
    h('main', { class: 'wrap wide', style: { marginTop: '20px' } },
      // 販売用のシステム管理者：大会は作らない。登録状況を上に出す
      salesSuper ? opsBox : null,
      h('div', { class: 'row' }, h('h2', { style: { fontSize: '1.3rem' } }, salesSuper ? '大会一覧（すべての団体）' : isSuperUser() || isViewer() ? '大会一覧（すべての地域）' : '大会一覧'), h('span', { class: 'spacer' }),
        // たまにしか使わないバックアップは折りたたむ（［大会を作成］を迷わず押せるように）
        isViewer() || (salesSuper && !isSuperUser()) ? null : h('details', { class: 'more-fold' }, h('summary', { class: 'btn btn-sm' }, 'バックアップ・復元'), h('div', { class: 'more-pop' },
          isSuperUser() ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => downloadBackup('/api/admin/backup', `INFINEX_全データ_backup_${stampNow()}.json`) }, '全データのバックアップ') : null,
          salesSuper ? null : h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openRestore(navigate) }, 'バックアップから復元'))),
        isViewer() ? h('span', { class: 'tag' }, '👁 閲覧専用') : salesSuper ? null : h('button', { class: 'btn btn-primary', type: 'button', onclick: createDialog }, '＋ 大会を作成')),
      PLAN ? h('div', { class: `plan-bar p-${PLAN.key}` },
        h('strong', null, PLAN.label),
        PLAN.key === 'ended' ? h('span', null, '大会の閲覧だけできます')
          : h('span', null, `大会 ${PLAN.tournaments} / ${PLAN.maxTournaments}`, h('i', null, '・'), PLAN.maxTeams ? `1大会 ${PLAN.maxTeams}チームまで` : 'チーム数は通常の上限まで', h('i', null, '・'), '1大会1カテゴリ'),
        PLAN.key === 'paid' && PLAN.cancelAt ? h('span', { class: 'plan-note' }, `${ymd(PLAN.cancelAt)}で終了予定`) : null,
        PLAN.key === 'paid' && PLAN.status === 'past_due' ? h('span', { class: 'plan-note' }, 'お支払いが確認できていません。カード情報をご確認ください') : null,
        h('span', { class: 'spacer' }),
        !['paid', 'invited'].includes(PLAN.key) && PLAN.billing ? h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: goCheckout }, PLAN.key === 'ended' ? '有料プランを再開（月額1,000円）' : '有料プランにする（月額1,000円）') : null,
        PLAN.portal ? h('button', { class: 'btn btn-sm', type: 'button', onclick: goPortal }, '契約・お支払い') : null) : null,
      (isSuperUser() || isViewer()) && owners.length > 1 ? h('div', { class: 'chips', style: { marginTop: '8px' } },
        [['all', `すべて（${all.length}）`], ...owners.map(([k, l]) => [k, `${l}（${all.filter((t) => ownerKey(t) === k).length}）`])].map(([k, l]) =>
          h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(listFilter === k), onclick: () => { listFilter = k; listView(root, navigate); } }, l))) : null,
      own.length ? null : h('div', { class: 'panel empty', style: { marginTop: '16px' } },
        h('p', { style: { marginTop: 0 } }, '大会はまだありません。'),
        salesSuper ? null : h('button', { class: 'btn btn-primary', type: 'button', onclick: createDialog }, '最初の大会を作成')),
      own.length ? agendaList(own, tRow) : null,
      sharedList.length ? h('section', null, h('h3', { class: 'group-title' }, '全体管理者から共有された大会'),
        h('p', { class: 'muted small', style: { margin: '-4px 0 10px' } }, '閲覧と、コピーして自分の大会を作ることができます（編集はできません）。'),
        h('div', { class: 't-grid' }, sharedList.map(tCard))) : null));
}

// ---------- 大会画面 ----------

async function tournamentView(root, id, navigate) {
  let data = null;
  let templates = null;
  const st = {
    catId: store.get(`a:${id}:cat`),
    sub: (() => { const v = store.get(`a:${id}:sub`, isOp() ? 'dash' : 'settings'); return isOp() && !['dash', 'schedule', 'results', 'standings', 'fees'].includes(v) ? 'dash' : v; })(),
    moveSel: null,
    drafts: {}, // カテゴリID → {assignment, order, warnings}
    preview: {}, // カテゴリID → {matches, warnings}
    resultFilter: 'pending',
    unlocked: false, // 公開中のロックを一時解除しているか（この画面を開いている間だけ）
  };
  // ロックを一時解除している間は、設定・チーム・日程の変更に ?unlock=1 を付ける
  // eslint-disable-next-line no-shadow
  const api = (method, path, body) => apiBase(method,
    st.unlocked && method !== 'GET' && /^\/api\/admin\/(categories|teams|tournaments\/[^/]+\/categories)/.test(path) ? `${path}${path.includes('?') ? '&' : '?'}unlock=1` : path, body);
  // 変更できない表示：閲覧専用アカウント、または全体管理者から共有された大会（閲覧とコピーだけ）
  const ro = () => isViewer() || !!(data && data.tournament.readonly);
  const isLocked = () => ro() || (data && data.tournament.status !== 'draft' && !st.unlocked);
  // 閲覧専用アカウントでは、中の入力欄・ボタンをまとめて無効に（見やすさのため薄くはしない）
  const readOnly = (el) => (ro() ? h('fieldset', { class: 'lockable ro', disabled: true }, el) : el);

  async function load() {
    const res = await api('GET', `/api/admin/tournaments/${id}${data ? `?rev=${data.tournament.rev}` : ''}`);
    markFetched();
    if (res.unchanged) return false;
    data = res;
    setRefereeMode(((data.tournament.settings || {}).referee || {}).mode);
    if (!data.categories.find((c) => c.id === st.catId)) st.catId = data.categories[0]?.id || null;
    return true;
  }
  const reload = async () => { data = null; await load(); render(); };

  try { await load(); } catch (e) {
    if (e instanceof ApiError && e.status === 401) return loginView(root, () => tournamentView(root, id, navigate));
    return mount(root, adminHeader('大会運営', navigate, true), h('p', { class: 'empty' }, e.message));
  }
  render();
  if (new URLSearchParams(location.search).get('add')) {
    history.replaceState(null, '', location.pathname);
    addCategory();
  } else askLiveToday();

  // 大会当日なのに「準備中」「公開中」のままのとき、「開催中」に切り替えるか確認する（1日1回だけ聞く）
  async function askLiveToday() {
    const t = data && data.tournament;
    if (!t || !ME || ME.role === 'operator' || ME.role === 'viewer' || ro()) return;
    if (t.status !== 'draft' && t.status !== 'published') return;
    if (!data.categories.some((c) => c.matches && c.matches.length)) return; // まだ日程が無い（作ったばかりの）大会では聞かない
    const today = todayStr();
    if (!t.date || today < t.date || today > (t.end_date || t.date)) return;
    const key = `a:${id}:liveAsk`;
    if (store.get(key) === today) return;
    store.set(key, today);
    const msg = t.status === 'draft'
      ? '今日は大会の当日ですが、まだ「準備中」です。「開催中」にすると、保護者の閲覧ページも開けるようになり、日程・組み合わせは固定されます（結果の登録や時間の調整はできます）。'
      : '今日は大会の当日ですが、まだ「公開中」です。「開催中」に切り替えますか？ 組み合わせは固定されます（結果の登録や時間の調整はできます）。';
    if (!(await confirmDialog('「開催中」に切り替えますか？', msg, '開催中にする'))) return;
    if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { status: 'live' }), '「開催中」にしました')) await reload();
  }

  // 自動更新はしない（「更新」ボタンで読み込む）。5分以上たって画面に戻ってきたときだけ、入力中でなければ1回確認する
  function canRefresh() {
    const a = document.activeElement;
    return !(document.querySelector('.modal-back') || st.moveSel || st.dirty || settingsDirty() || (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)));
  }
  // 自動更新はしない。最新の情報（関係者の仮登録など）は「更新」ボタン（取得した時刻つき）で読み込む
  // 画面を描く処理から使うので、定義の順番に左右されない関数宣言にする
  async function refreshNow() {
    if (!canRefresh()) throw new Error('入力中の内容があるため更新できません。保存するか、入力を終えてから押してください');
    const changed = await load();
    if (changed) render();
    return changed;
  }

  // 審判の割り振り：方式を選ぶと、試合をする2チームのどちらかに均等に割り振り、一覧に「審」のマークを付ける（データは書き込まない）
  function refereePanel(t, cat) {
    const mode = ((t.settings || {}).referee || {}).mode || 'none';
    const counts = cat && mode !== 'none' ? refereeCounts(cat) : {};
    const diffs = Object.values(counts).map((c) => Math.abs((mode === 'one' ? c.one : c.first) - c.played / 2));
    const maxDiff = diffs.length ? Math.ceil(Math.max(...diffs)) : 0;
    const summary = !diffs.length ? '' : mode === 'left'
      ? (maxDiff <= 1 ? `${cat.name}：左側（審判）の回数は、各チームとも試合数のほぼ半分です` : `${cat.name}：左側（審判）の回数に偏りがあります（試合数の半分との差が最大${maxDiff}回）。下のボタンで均等にそろえられます`)
      : `${cat.name}：各チームの担当は試合数のほぼ半分${mode === 'halves' ? '（前半）' : ''}です（差は最大${maxDiff}回）`;
    return h('section', { class: 'panel' },
      h('h2', null, '審判の割り振り'),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, '試合をする2チームのどちらかが審判を担当します。各チームの担当回数が均等になるよう自動で割り振り、日程・PDF・閲覧ページに「審」のマークを付けます。'),
      h('label', { class: 'field' }, h('span', null, '方式'), h('select', { onchange: async (e) => {
        const v = e.target.value;
        if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { referee: { mode: v } } }), v === 'none' ? '審判のマークを表示しないようにしました' : '審判を割り振りました')) await reload();
      } }, Object.entries(REF_MODES).map(([k, l]) => h('option', { value: k, selected: mode === k }, l)))),
      summary ? h('p', { class: 'small', style: { margin: '6px 0 0' } }, summary) : null,
      mode === 'left' && cat && !ro() ? [
        h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, '左右は「組み分け・日程」の日程で試合をタップして選び、［⇄ 左右を入れ替える］で変えられます。'),
        h('button', { class: 'btn btn-sm btn-block', type: 'button', style: { marginTop: '6px' }, onclick: async () => {
          if (!(await confirmDialog('左右をそろえます', `${cat.name}の試合の左右を入れ替えて、左側（審判）の担当が各チームで均等になるようにします。結果が入っている試合は得点も一緒に入れ替えるので、勝敗や順位は変わりません。［↶ 1つ前に戻す］で元に戻せます。`, 'そろえる'))) return;
          const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/balance-left`));
          if (r) { toast(r.changed ? `${r.changed}試合の左右を入れ替えました` : 'すでに均等になっています'); if (r.changed) await reload(); }
        } }, '左側の審判が均等になるように左右をそろえる')] : null);
  }

  // 大会運営者の左側の欄：大会の情報と状態（変更はできない）
  function opPanel(t, cat) {
    const STATE = { draft: '準備中', published: '公開中', live: '開催中', finished: '終了' };
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '4px' } }, t.name),
      h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, [printPeriod(t), t.venue].filter(Boolean).join('　')),
      h('span', { class: `tag${t.status === 'live' ? ' live' : ''}` }, STATE[t.status] || ''),
      h('p', { class: 'muted small', style: { margin: '10px 0 0' } }, '大会運営者は、結果の登録・修正、時間の調整、組み合わせの入れ替え、棄権の登録、PDF・SNS画像の出力ができます。大会の設定の変更は、大会の管理者が行います。'));
  }

  // ===== ダッシュボード：試合の進み具合・コートの状況・各組の順位・得点の状況・最近の結果 =====
  function dashView(t, cat) {
    const cfg = cat.config;
    const cache = { teams: teamMap(cat), codes: codeMap(cat) };
    const nm = (m, side) => sideInfo(m, side, cat, cache).text;
    const all = cat.matches;
    const done = all.filter((m) => m.status === 'confirmed');
    const pend = all.filter((m) => m.status === 'provisional');
    const rate = all.length ? Math.round((done.length / all.length) * 100) : 0;
    const goals = done.reduce((a, m) => a + (m.forfeit ? 0 : (m.home_score || 0) + (m.away_score || 0)), 0);
    const played = done.filter((m) => !m.forfeit).length;
    const withdrawn = (((t.settings || {}).withdrawn || {})[cat.id] || []).map((id) => cache.teams[id]).filter(Boolean);
    // コートの状況：コートごとに、まだ確定していない最初の試合と、その次
    const courts = [...new Set(all.map((m) => m.court))].sort((a, b) => a - b);
    const byCourt = courts.map((c) => {
      const rest = all.filter((m) => m.court === c && m.status !== 'confirmed').sort((a, b) => absMin(cfg, a) - absMin(cfg, b));
      return { c, now: rest[0], next: rest[1], left: rest.length };
    });
    // 得点：チームごとの総得点（不戦勝の得点は数えない）
    const gf = {};
    for (const m of done) if (!m.forfeit) { if (m.home_team_id) gf[m.home_team_id] = (gf[m.home_team_id] || 0) + (m.home_score || 0); if (m.away_team_id) gf[m.away_team_id] = (gf[m.away_team_id] || 0) + (m.away_score || 0); }
    const topGf = Object.entries(gf).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const big = done.filter((m) => !m.forfeit).sort((a, b) => (b.home_score + b.away_score) - (a.home_score + a.away_score))[0];
    const recent = done.slice().sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || absMin(cfg, b) - absMin(cfg, a)).slice(0, 8);
    const go = (sub) => { st.sub = sub; store.set(`a:${id}:sub`, sub); render(); };
    // 結果の報告待ち：開催中で、終わる時刻を過ぎたのに結果が確定していない試合
    const d0 = new Date(); const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
    const nowM = d0.getHours() * 60 + d0.getMinutes();
    const endOf = (m) => m.start_min + matchLengthFor(cfg, m);
    const late = t.status === 'live' ? all.filter((m) => m.status !== 'confirmed' && m.home_team_id && m.away_team_id && (() => {
      const date = dayDate(cat, dayOf(cfg, m.slot), t);
      return date && (date < today || (date === today && nowM >= endOf(m)));
    })()).sort((a, b) => absMin(cfg, a) - absMin(cfg, b)) : [];
    // 連戦：同じチームの次の試合が、この試合の終わりから30分以内に始まる
    const backToBack = (m) => [m.home_team_id, m.away_team_id].filter((tid) => all.some((x) => x.id !== m.id && (x.home_team_id === tid || x.away_team_id === tid)
      && dayOf(cfg, x.slot) === dayOf(cfg, m.slot) && x.start_min >= endOf(m) - 1 && x.start_min - endOf(m) <= 15));
    const lineText = (list = late) => [`【${t.name}】結果の報告のお願い`, '次の試合の結果がまだ届いていません。試合をしたチームは、本部のLINEへ結果の報告をお願いします。', '',
      ...list.map((m) => `・${toHHMM(m.start_min)} ${courtName(cfg, m.court)}　${nm(m, 'home')} − ${nm(m, 'away')}`), '', '※連戦のチームは、次の試合の前に報告してください。'].join('\n');
    const card = (title, ...kids) => h('section', { class: 'dash-card' }, h('h3', null, title), ...kids);
    const scoreText = (m) => (m.status === 'confirmed' ? `${m.home_score} - ${m.away_score}${m.home_pk != null ? `（PK${m.home_pk}-${m.away_pk}）` : ''}` : 'vs');
    return h('div', { class: 'dash' },
      h('div', { class: 'dash-actions no-print' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('results') }, '結果を入力'),
        h('button', { class: 'btn', type: 'button', onclick: () => go('schedule') }, '日程・入れ替え'),
        h('button', { class: 'btn', type: 'button', onclick: () => openRetime(cat) }, '時間の調整'),
        isViewer() ? null : h('button', { class: 'btn btn-line', type: 'button', onclick: () => openTemplates({ ...t, notices: data.notices }, { cats: data.categories, outline: (t.settings || {}).outline, readOnly: ro(), onNotice: ro() ? null : (text) => noticeFromText(t, text) }) }, 'LINEで送る文'),
        t.status === 'draft' ? null : h('a', { class: 'btn', href: `/t/${t.slug}`, target: '_blank', rel: 'noopener', title: '保護者が見ている画面を別のタブで開きます' }, '保護者の画面を見る'),
        // SNS画像・PDFはすぐ上の帯にもある。たまに使うものと合わせて折りたたむ
        h('details', { class: 'more-fold', open: st.dashMore, ontoggle: (e) => { st.dashMore = e.target.open; } }, h('summary', { class: 'btn' }, ro() ? 'そのほか' : '棄権・チームの入れ替えなど'), h('div', { class: 'more-pop' },
          ro() ? null : h('button', { class: 'btn btn-danger', type: 'button', onclick: () => openWithdraw(t, cat) }, '棄権・キャンセル'),
          ro() ? null : h('button', { class: 'btn', type: 'button', onclick: () => openSwap(cat) }, 'チームを入れ替える'),
          simple() ? null : h('button', { class: 'btn', type: 'button', onclick: () => openSnsChooser(t, data.categories, cat.id, { canPhoto: !isOp() }) }, 'SNS画像'),
          h('button', { class: 'btn', type: 'button', onclick: () => openPrintDialog(t, data.categories, cat.id) }, 'PDFで出力'),
          // 写真販売用の書き出しはINFINITY版だけ（販売版には出さない）
          SALES ? null : h('button', { class: 'btn', type: 'button', title: '写真販売サイト（MUGEN PHOTO）で読み込むファイルを作ります', onclick: () => exportForPhoto(t) }, '写真販売用に書き出す')))),
      statsStrip(t),
      h('div', { class: 'dash-grid' },
        t.status === 'live' ? card(`結果の報告待ち（${late.length}試合）`,
          late.length ? [
            h('div', { class: 'dash-recent' }, late.slice(0, 12).map((m) => {
              const b2b = backToBack(m);
              const prevDay = dayDate(cat, dayOf(cfg, m.slot), t) < today;
              const mins = Math.max(0, nowM - endOf(m));
              const elapsed = prevDay ? '前日の試合' : mins >= 60 ? `${Math.floor(mins / 60)}時間${mins % 60 ? `${mins % 60}分` : ''}経過` : `${mins}分経過`;
              return h('div', { class: 'dash-m late' }, h('span', { class: 'num' }, toHHMM(m.start_min)), h('span', null, `${courtName(cfg, m.court)}　${nm(m, 'home')} - ${nm(m, 'away')}`),
                m.status === 'provisional' ? h('em', null, '承認待ち') : h('em', { class: 'late' }, elapsed),
                b2b.length ? h('em', { class: 'b2b' }, `連戦：${b2b.map((x) => (cache.teams[x] || {}).name).join('・')}`) : null);
            })),
            h('div', { class: 'row', style: { gap: '8px' } },
              h('button', { class: 'btn btn-sm btn-line', type: 'button', onclick: () => openLateLine(late, lineText, nm, cfg) }, 'LINEで送る文を作る'),
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => go('results') }, '結果を入力'))]
            : h('p', { class: 'muted small', style: { margin: 0 } }, '時間を過ぎて結果が届いていない試合はありません')) : null,
        awardsCard(cat, { t, onInput: () => go('results') }),
        finishCard(cat, card),
        card('試合の進み具合',
          h('div', { class: 'dash-big' }, h('b', null, `${rate}`), h('span', null, '%'), h('small', null, `${done.length} / ${all.length} 試合が確定`)),
          h('div', { class: 'dash-bar' }, h('i', { style: { width: `${rate}%` } })),
          h('div', { class: 'dash-kv' }, h('span', null, '承認待ち'), h('b', null, `${pend.length}試合`)),
          withdrawn.length ? h('div', { class: 'dash-kv' }, h('span', null, '棄権'), h('b', null, withdrawn.map((x) => x.name).join('、'))) : null,
          ...(ro() ? [] : withdrawn.map((x) => {
            const on = (cat.tm_teams || []).includes(x.id);
            return h('div', { class: 'dash-kv' }, h('span', null, on ? `${x.name}の枠：TM` : `${x.name}の枠`),
              h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
                if (await run(() => api('POST', `/api/admin/categories/${cat.id}/tm`, { teamId: x.id, on: !on }), on ? 'TMの表示をやめました' : 'トレーニングマッチとして表示します')) await reload();
              } }, on ? 'TMの表示をやめる' : 'トレーニングマッチにする'));
          })),
          // TMの試合ごとの相手（決まっていれば登録する）
          ...(ro() ? [] : all.filter((m) => tmSide(m, cat)).sort((a, b) => absMin(cfg, a) - absMin(cfg, b)).map((m) => {
            const real = tmSide(m, cat) === 'home' ? 'away' : 'home';
            const opp = (cat.tm_opp || {})[m.id];
            return h('div', { class: 'dash-kv dash-tm' },
              h('span', null, h('small', null, `TM　${toHHMM(m.start_min)}　${courtName(cfg, m.court)}${m.stage === 'knockout' ? `　${m.label}` : ''}`), h('br'), `${nm(m, real)} vs ${opp || '（相手は当日調整）'}`),
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openTmOpponent(cat, m, nm(m, real), opp) }, opp ? '相手を変更' : '相手を登録'));
          }))),
        card('得点の状況',
          h('div', { class: 'dash-big' }, h('b', null, String(goals)), h('span', null, '点'), h('small', null, played ? `1試合平均 ${(goals / played).toFixed(1)}点` : 'まだ試合がありません')),
          big ? h('div', { class: 'dash-kv' }, h('span', null, '最多得点の試合'), h('b', null, `${nm(big, 'home')} ${big.home_score}-${big.away_score} ${nm(big, 'away')}`)) : null,
          topGf.length ? h('ol', { class: 'dash-rank' }, topGf.map(([tid, n]) => h('li', null, h('span', null, (cache.teams[tid] || {}).name || ''), h('b', null, `${n}点`)))) : null),
        card('コートの状況',
          h('div', { class: 'dash-courts' }, byCourt.map(({ c, now, next, left }) => h('div', { class: 'dash-court' },
            h('div', { class: 'dash-court-h' }, h('b', null, courtName(cfg, c)), h('span', null, left ? `残り${left}試合` : '終了')),
            now ? h('div', { class: `dash-m${now.status === 'provisional' ? ' wait' : ''}` }, h('span', { class: 'num' }, toHHMM(now.start_min)), h('span', null, `${nm(now, 'home')} - ${nm(now, 'away')}`), now.status === 'provisional' ? h('em', null, '承認待ち') : null) : h('div', { class: 'muted small' }, 'すべて終了'),
            next ? h('div', { class: 'dash-m sub' }, h('span', { class: 'num' }, toHHMM(next.start_min)), h('span', null, `${nm(next, 'home')} - ${nm(next, 'away')}`)) : null)))),
        cat.config.format !== 'knockout' ? card('各組の順位',
          h('div', { class: 'dash-groups' }, Object.entries(cat.standings || {}).sort().map(([g, x]) => h('div', { class: 'dash-group' },
            h('div', { class: 'dash-group-h' }, h('b', null, `${g}組`), h('span', null, x.complete ? '確定' : '途中経過')),
            h('table', null, h('tbody', null, x.rows.map((r) => h('tr', { class: withdrawn.some((w) => w.id === r.teamId) ? 'wd' : '' },
              h('td', { class: 'num' }, String(r.rank)), h('td', null, (cache.teams[r.teamId] || {}).name || ''), h('td', { class: 'num' }, `${r.pts}点`), h('td', { class: 'num muted' }, r.gd > 0 ? `+${r.gd}` : String(r.gd)))))))))) : null,
        card('最近の結果',
          recent.length ? h('div', { class: 'dash-recent' }, recent.map((m) => h('div', { class: 'dash-m' }, h('span', { class: 'num' }, toHHMM(m.start_min)), h('span', null, `${nm(m, 'home')}`), h('b', { class: 'num' }, scoreText(m)), h('span', null, nm(m, 'away')), m.forfeit ? h('em', null, '不戦勝') : null)))
            : h('p', { class: 'muted small' }, 'まだ確定した試合がありません'))));
  }

  // 棄権・キャンセル、TMの相手（画面は web-ops.js。スマートフォンの運営画面と共通）
  function openTmOpponent(cat, m, realName, current) { return opsTmOpponent(data.categories, cat, m, realName, current, reload); }
  function openWithdraw(t, cat) { return opsWithdraw(t, cat, reload); }

  // 大会の状況をひと目で：確定した試合・承認待ち・次の試合・予定との差（全カテゴリの合計）
  function statsStrip(t) {
    const all = data.categories.flatMap((c) => c.matches.map((m) => ({ m, c })));
    if (!all.length) return null;
    const done = all.filter(({ m }) => m.status === 'confirmed').length;
    const pend = all.filter(({ m }) => m.status === 'provisional').length;
    const rest = all.filter(({ m }) => m.status === 'none' && m.home_team_id && m.away_team_id).sort((a, b) => absMin(a.c.config, a.m) - absMin(b.c.config, b.m));
    const next = rest[0];
    const delay = all.filter(({ m }) => m.time_changed).length;
    const card = (label, value, sub, accent) => h('div', { class: `stat-card${accent ? ' accent' : ''}` },
      h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, value, sub ? h('small', null, sub) : null));
    return h('div', { class: 'stat-strip no-print' },
      card('確定した試合', String(done), ` / ${all.length}`),
      card('承認待ち', String(pend), null, pend > 0),
      card('次の試合', next ? toHHMM(next.m.start_min) : '—', next ? ` ${courtName(next.c.config, next.m.court)}` : null),
      card('時刻を変えた試合', String(delay), null));
  }

  // ロックの案内：ロックに関係する画面（設定・チーム・組み分け）でだけ、タブのすぐ下に出す。閲覧専用・共有・解除中は、どの画面でも上に出す
  function lockHere() { return isViewer() || !!(data && data.tournament.readonly) || !!st.unlocked || !data.categories.length; }

  // いま操作している大会：大会名を省略せずに大きく出す（似た名前の大会を取り違えて変更しないように）
  function currentBanner(t) {
    return h('section', { class: 'tv-current no-print', style: `--cat:${ageColor((data.categories[0] || {}).name || '', 0)}` },
      h('div', { class: 'tv-current-label' }, 'いま操作している大会'),
      h('div', { class: 'tv-current-name' }, catBadges(data.categories, { size: 'md', fallbackName: t.name }), h('strong', null, t.name)),
      h('div', { class: 'tv-current-meta' }, stateBadge(t.status), h('span', null, periodLabel(t)), t.venue ? h('span', null, t.venue) : null));
  }

  function render() {
    const t = data.tournament;
    const ages = data.categories.map((c) => c.name);
    document.title = `${ages.length ? `【${ages.join('・')}】` : ''}${t.name} | 大会運営`;
    const cat = data.categories.find((c) => c.id === st.catId);
    const editable = (t.status === 'draft' || t.status === 'published') && !isLocked();
    mount(root,
      adminHeader([catBadges(data.categories, { size: 'sm', fallbackName: t.name }), h('span', { class: 'head-tname' }, t.name)], navigate, true, t.status),
      h('main', { class: 'wrap wide', style: { marginTop: '16px' } },
        currentBanner(t),
        h('div', { class: 'admin-layout split' },
          foldAside(isOp() ? h('aside', { class: 'no-print' }, opPanel(t, cat), sharePanel(t), simple() ? null : lostPanel()) : h('aside', { class: 'no-print' }, readOnly(infoPanel(t)), statusPanel(t), modePanel(t), readOnly(refereePanel(t, cat)), sharePanel(t), isSuperUser() ? regionSharePanel(t) : null, outlinePanel(t), simple() ? null : readOnly(lostPanel()), readOnly(parkingPanel(t)), readOnly(sponsorPanel()), backupPanel(t))),
          h('div', null,
            // 数字のまとめはダッシュボードに出す（ほかのタブでは、開いた作業をすぐ見えるようにする）。カテゴリが1つのときは切り替えを出さない
            data.categories.length === 1 && oneCategory() ? null : h('div', { class: 'row no-print' },
              h('div', { class: 'chips', style: { flex: 1 } },
                data.categories.map((c, i) => h('button', { class: 'chip-btn cat-chip', type: 'button', 'aria-pressed': String(c.id === st.catId), style: `--cat:${ageColor(c.name, i)}`,
                  onclick: () => switchCategory(c) }, h('i', { class: 'cat-dot' }), c.name, h('small', null, `${c.teams.length}チーム`)))),
              isOp() || (oneCategory() && data.categories.length) ? null : h('button', { class: 'btn btn-sm', type: 'button', disabled: isLocked(), onclick: addCategory }, '＋ カテゴリを追加')),
            isOp() || !lockHere() ? null : lockBanner(t),
            cat ? categoryView(t, cat, editable) : h('div', { class: 'panel empty', style: { marginTop: '12px' } }, 'カテゴリ（U7〜U12）を追加すると、チーム登録と日程作成ができます。')))));
    // スマホ：横に並んだタブの、いま選んでいるものが見える位置まで動かす
    const bar = root.querySelector('.cat-tabs'), cur = bar && bar.querySelector('[aria-pressed="true"]');
    if (cur) bar.scrollLeft = cur.offsetLeft - bar.offsetLeft - (bar.clientWidth - cur.offsetWidth) / 2;
  }

  // ----- バックアップ（この大会をファイルに保存） -----

  function backupPanel(t) {
    return h('section', { class: 'panel' },
      h('h2', null, 'バックアップ'),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, '設定・チーム・組み分け・日程・結果・要項・スポンサー・忘れ物を、1つのファイルに保存します。大会のデータは変更されません。'),
      h('button', { class: 'btn btn-sm btn-block', type: 'button', onclick: () => downloadBackup(`/api/admin/tournaments/${id}/backup`, `${safeName(t.name)}_backup_${stampNow()}.json`) }, 'この大会をファイルに保存'),
      h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, '戻すときは、大会一覧の［バックアップから復元］から、新しい大会として追加します。'));
  }

  // ----- 地域管理者への共有（全体管理者のみ） -----

  function regionSharePanel(t) {
    const box = h('section', { class: 'panel' });
    const cur = t.shared_with;
    const f = { mode: cur === 'all' ? 'all' : Array.isArray(cur) && cur.length ? 'some' : 'none', ids: Array.isArray(cur) ? [...cur] : [] };
    let users = null;
    const draw = () => mount(box,
      h('h2', null, '地域管理者への共有'),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, '共有した地域管理者は、この大会を閲覧し、コピーして自分の大会を作れます（編集はできません）。'),
      [['none', '共有しない'], ['all', 'すべての地域管理者'], ['some', '地域管理者を選ぶ']].map(([k, l]) => h('label', { class: 'check' },
        h('input', { type: 'radio', name: 'region-share', checked: f.mode === k, onchange: async () => {
          f.mode = k;
          if (k === 'some' && !users) users = (await run(() => api('GET', '/api/admin/users')) || { users: [] }).users.filter((u) => u.role === 'region');
          draw();
        } }), l)),
      f.mode === 'some' ? h('div', { class: 'scope-list' }, users === null ? h('span', { class: 'muted small' }, '読み込み中…')
        : users.length ? users.map((u) => h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: f.ids.includes(u.id), onchange: (e) => { f.ids = e.target.checked ? [...f.ids, u.id] : f.ids.filter((x) => x !== u.id); } }),
          `${u.region || '（地域未設定）'}　${u.name}`)) : h('span', { class: 'muted small' }, '地域管理者がいません')) : null,
      h('button', { class: 'btn btn-sm btn-block', type: 'button', style: { marginTop: '8px' }, onclick: async () => {
        const v = f.mode === 'all' ? 'all' : f.mode === 'some' ? f.ids : null;
        if (f.mode === 'some' && !f.ids.length) { toast('共有する地域管理者を選んでください', true); return; }
        if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { shared_with: v }), v ? '共有しました' : '共有をやめました')) await reload();
      } }, '共有の設定を保存'));
    if (f.mode === 'some') run(() => api('GET', '/api/admin/users')).then((r) => { users = ((r || {}).users || []).filter((u) => u.role === 'region'); draw(); });
    draw();
    return box;
  }

  // ----- 公開中のロック -----

  function lockBanner(t) {
    if (data && data.tournament.readonly) {
      return h('div', { class: 'lock-banner viewer no-print' },
        h('span', null, '👁 全体管理者から共有された大会です。設定・チーム・日程・結果などの閲覧と、PDF・Excelの出力ができます（編集はできません）。この大会をもとに自分の大会を作るときは、コピーしてください。'),
        h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => openCopyDialog(t, navigate) }, 'コピーして自分の大会を作る'));
    }
    if (isViewer()) {
      return h('div', { class: 'lock-banner viewer no-print' },
        h('span', null, '👁 閲覧専用のアカウントです。設定・チーム・日程・結果などの確認と、PDF・Excelの出力ができます（変更はできません）。'));
    }
    if (t.status === 'draft') return null;
    const STATE = { published: '公開中', live: '開催中', finished: '終了' };
    if (st.unlocked) {
      return h('div', { class: 'lock-banner open no-print' },
        h('span', null, '🔓 ロックを一時解除しています。設定・チーム・日程を変更できます（この画面を閉じるか、再読み込みすると元に戻ります）。'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { st.unlocked = false; render(); toast('ロックに戻しました'); } }, 'ロックに戻す'));
    }
    return h('div', { class: 'lock-banner no-print' },
      h('span', null, `🔒 ${STATE[t.status]}のため、カテゴリの設定・チームの追加と削除・組み分け・日程はロックされています（誤操作防止）。結果の登録・時間調整・チーム名の修正はこのまま行えます。`),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        const ok = await confirmDialog('ロックを一時解除します', `${STATE[t.status]}の大会です。設定や日程を変えると、閲覧ページの内容もすぐに変わります。保護者に案内済みの日程を変える場合は、あわせてお知らせしてください。${t.status !== 'published' ? '（開催中・終了の大会では、解除しても日程の作り直しはできません）' : ''}`, 'ロックを解除する', true);
        if (!ok) return;
        st.unlocked = true; render();
      } }, 'ロックを一時解除'));
  }

  // ----- カテゴリの切り替え（保存していない設定があれば確認） -----

  // 設定画面の内容が、開いた時点（または最後に保存した時点）から変わっているか
  const settingsDirty = () => !!(st.sub === 'settings' && st.form && st.form.base != null && st.form.snap() !== st.form.base);

  async function leaveSettings() {
    if (settingsDirty()) st.dirty = st.form.catId;
    if (!st.dirty) return true;
    const c = data.categories.find((x) => x.id === st.dirty);
    const ok = await confirmDialog(`${c ? c.name : 'カテゴリ'}の設定が保存されていません`, '切り替えると、入力した内容は失われます。保存する場合は「キャンセル」を押して、「設定を保存」を押してください。', '保存せずに切り替える', true);
    if (ok) { st.dirty = null; st.form = null; }
    return ok;
  }

  // ほかの画面に移るとき・ブラウザを閉じるときも、未保存の設定があれば確認する
  window.__leaveGuard = leaveSettings;
  window.onbeforeunload = () => (settingsDirty() || st.dirty ? true : undefined);

  async function switchCategory(c) {
    if (c.id === st.catId) return;
    if (!(await leaveSettings())) return;
    st.catId = c.id; store.set(`a:${id}:cat`, c.id); st.moveSel = null;
    render();
    toast(`${c.name} に切り替えました`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ----- 左側: 状態・共有・大会情報 -----

  // かんたん作成の大会か（参加費・領収書・SNS画像・忘れ物・一般公開を出さない）
  function simple() { return ((data && data.tournament && data.tournament.settings) || {}).mode === 'simple'; }
  // 作り方の切り替え：かんたん ⇄ 多機能（データは消さない。出す機能が変わるだけ）
  function modePanel(t) {
    if (ro() || isViewer()) return null;
    const on = simple();
    return h('section', { class: 'panel mode-panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '作り方'), h('span', { class: `tag ${on ? 'mode-tag' : ''}` }, on ? 'かんたん' : '多機能')),
      h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, on
        ? 'チーム・日程・結果・保護者への共有・要項・スポンサーだけを出しています。参加費・領収書、SNS画像、忘れ物、クラブのサイトへの一般公開も使うときは、多機能にしてください。'
        : 'すべての機能を出しています。使わない機能を隠してすっきりさせたいときは、かんたんにできます（データは消えません）。'),
      h('button', { class: `btn btn-block ${on ? 'btn-primary' : 'btn-ghost'}`, type: 'button', onclick: async () => {
        const to = on ? 'full' : 'simple';
        const msg = to === 'full' ? '参加費・領収書、SNS画像、忘れ物、クラブのサイトへの一般公開が使えるようになります。今のデータはそのままです。'
          : '参加費・領収書、SNS画像、忘れ物、クラブのサイトへの一般公開を画面から隠します。登録済みの参加費・忘れ物などのデータは消えず、多機能に戻せばまた表示されます。忘れ物のお知らせは保護者の画面に出なくなり、「大会結果・速報」にも載らなくなります。';
        if (!(await confirmDialog(to === 'full' ? '多機能にします' : 'かんたんにします', msg, to === 'full' ? '多機能にする' : 'かんたんにする'))) return;
        if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { mode: to } }), to === 'full' ? '多機能にしました' : 'かんたんにしました')) await reload();
      } }, on ? '多機能にする' : 'かんたんにする'));
  }

  function statusPanel(t) {
    const order = ['draft', 'published', 'live', 'finished'];
    const set = async (s) => {
      if (s === t.status) return;
      const back = order.indexOf(s) < order.indexOf(t.status);
      if (s === 'live' && !(await confirmDialog('大会を開催中にします', '組み合わせと日程が固定されます。以降はコートごとの時間調整と結果の確定ができます。', '開催中にする'))) return;
      if (back && (t.status === 'live' || t.status === 'finished') && !(await confirmDialog(`「${STATUS[s].label}」に戻します`, '組み合わせを編集できるようになります。日程を作り直すと、登録済みの結果は消えます。', '戻す', true))) return;
      if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { status: s }), `「${STATUS[s].label}」にしました`)) await reload();
    };
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '8px' } }, '大会の状態'),
      h('div', { class: 'chips', style: { flexWrap: 'wrap', paddingTop: 0 } }, order.map((s) =>
        h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(s === t.status), disabled: ro() && s !== t.status, onclick: () => set(s) }, STATUS[s].label))),
      h('p', { class: 'muted small', style: { margin: '6px 0 0' } }, STATUS[t.status].note));
  }

  function sharePanel(t) {
    const viewUrl = `${location.origin}/t/${t.slug}`;
    const lineText = `【${t.name}】\n試合の日程・結果はこちら\n${viewUrl}`;
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '8px' } }, '共有'),
      h('div', { class: 'stack small' },
        h('div', null, h('strong', null, '閲覧ページ（保護者向け）'),
          t.status === 'draft' ? h('p', { class: 'muted', style: { margin: 0 } }, '「公開中」にすると見られるようになります') : null,
          h('div', { class: 'row' }, h('a', { href: viewUrl, target: '_blank', rel: 'noopener', style: { overflowWrap: 'anywhere' } }, viewUrl),
            h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(viewUrl) }, 'コピー'))),
        t.status === 'draft' ? null : h('a', { class: 'btn btn-block btn-primary', href: viewUrl, target: '_blank', rel: 'noopener' }, '保護者の画面を見る'),
        h('button', { class: 'btn btn-block', type: 'button', onclick: () => copyText(lineText) }, 'LINE用の案内文をコピー'),
        openChatField(t),
        t.status === 'draft' ? null : h('div', { class: 'open-share' }, h('strong', null, '審判用リンク（LINEで結果報告）'),
          teamReportPanel(t, { canSetApproval: !isOp() && !ro(), readonly: ro() })),
        openShare(t)));
  }

  // LINEのオープンチャット：URLを入れると、保護者の画面に「オープンチャット」のボタンが出る
  function openChatField(t) {
    const cur = (t.settings || {}).openChat || '';
    let v = cur;
    const canSet = !isOp() && !ro();
    return h('div', { class: 'open-share' },
      h('strong', null, 'LINEのオープンチャット'),
      h('input', { type: 'url', value: cur, placeholder: 'https://line.me/ti/g2/…', disabled: !canSet, 'aria-label': 'オープンチャットのURL', oninput: (e) => { v = e.target.value.trim(); } }),
      canSet ? h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        if (v === cur) return toast('変更はありません');
        if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { openChat: v } }), v ? '保存しました。保護者の画面にボタンが出ます' : 'オープンチャットのボタンを外しました')) await reload();
      } }, '保存') : null,
      h('p', { class: 'muted', style: { margin: 0 } }, 'オープンチャットの「共有」→「リンクをコピー」で取れるURLです。オープンチャット側には、上の閲覧ページのURLを貼っておくと行き来できます。'));
  }

  // クラブのサイト（大会結果・速報）に載せるかどうか。保護者用のURLとは別のURLで、忘れ物・駐車券・要項は出ない
  function openShare(t) {
    if (simple()) return null; // かんたん作成の大会は、クラブのサイトへの一般公開を使わない
    const s = t.settings || {};
    const on = s.publicListing === true && !!s.publicSlug;
    const openUrl = on ? `${location.origin}/open/${s.publicSlug}` : '';
    const canSet = !isOp() && !ro();
    return h('div', { class: 'open-share' },
      h('strong', null, 'クラブのサイトに一般公開'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, disabled: !canSet, onchange: async (e) => {
        const v = e.target.checked;
        if (v && !(await confirmDialog('クラブのサイトに載せます', '日程・結果・順位表・トーナメント表が、どなたでも見られる「大会結果・速報」のページに載ります。忘れ物・駐車券・要項・保護者用のURLは載りません。', '載せる'))) { e.target.checked = false; return; }
        if (!(await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { publicListing: v } }), v ? 'クラブのサイトに載せました' : 'クラブのサイトから外しました'))) { e.target.checked = !v; return; }
        await reload();
      } }), '「大会結果・速報」に載せる'),
      t.status === 'draft' && on ? h('p', { class: 'muted', style: { margin: 0 } }, '「公開中」にすると載ります') : null,
      on ? h('div', { class: 'row' }, h('a', { href: openUrl, target: '_blank', rel: 'noopener', style: { overflowWrap: 'anywhere' } }, openUrl),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(openUrl) }, 'コピー')) : null,
      h('p', { class: 'muted', style: { margin: 0 } }, on ? '保護者用のURL・QRはこれまでどおり使えます。' : '載せても、保護者用のURL・QRは変わりません。'));
  }

  function infoPanel(t) {
    const f = { name: t.name, date: t.date || '', end_date: t.end_date || t.date || '', venue: t.venue || '', logo: t.logo, show_logo: !!t.show_logo };
    const va = venueAddressOf(t);
    const addr = { venueZip: va.zip, venueAddress: va.addr };
    const preview = h('div');
    const drawLogo = () => mount(preview, f.logo ? h('div', { class: 'row' }, h('img', { src: f.logo, alt: '大会ロゴ', width: 56, height: 56, style: { objectFit: 'contain', background: '#fff', borderRadius: '50%' } }),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.logo = null; drawLogo(); } }, 'ロゴを外す')) : h('span', { class: 'muted small' }, 'ロゴは未設定です'));
    drawLogo();
    const form = h('div', { class: 'stack', style: { marginTop: '12px' } },
        h('label', { class: 'field' }, h('span', null, '大会名'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, '開始日'), h('input', { type: 'date', value: f.date, oninput: (e) => { f.date = e.target.value; } })),
          h('label', { class: 'field' }, h('span', null, '終了日'), h('input', { type: 'date', value: f.end_date, oninput: (e) => { f.end_date = e.target.value; } }))),
        h('p', { class: 'muted small', style: { margin: 0 } }, '最大4日間です。期間を変えると、各カテゴリの開催日も合わせて調整されます。'),
        h('label', { class: 'field' }, h('span', null, '会場'), h('input', { type: 'text', value: f.venue, oninput: (e) => { f.venue = e.target.value; } })),
        h('div', { class: 'grid-form addr-form' },
          h('label', { class: 'field' }, h('span', null, '郵便番号'), h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'postal-code', value: addr.venueZip, placeholder: '123-4567', maxlength: 8, oninput: (e) => { addr.venueZip = e.target.value; } })),
          h('label', { class: 'field addr-wide' }, h('span', null, '住所'), h('input', { type: 'text', autocomplete: 'street-address', value: addr.venueAddress, placeholder: '例：埼玉県南埼玉郡宮代町 ○○1-2-3', maxlength: 120, oninput: (e) => { addr.venueAddress = e.target.value; } }))),
        h('p', { class: 'muted small', style: { margin: 0 } }, '住所を入れると、保護者の画面の会場名に「地図」のボタンが付き、Googleマップで開けます（住所が空欄なら会場名で探します）。要項の基本情報に「会場の住所」も入れられます。'),
        h('div', null, h('span', { class: 'small', style: { fontWeight: 700 } }, '大会ロゴ'), preview,
          h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', 'aria-label': '大会ロゴの画像', onchange: async (e) => {
            const v = await run(() => resizeImage(e.target.files[0], 320));
            if (v) { f.logo = v; drawLogo(); }
          } })),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.show_logo, onchange: (e) => { f.show_logo = e.target.checked; } }), 'ロゴを表示する（大会・チームとも）'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
          if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { ...f, settings: { venueZip: addr.venueZip, venueAddress: addr.venueAddress } }), '保存しました')) await reload();
        } }, '大会情報を保存'),
        h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: async () => {
          if (!(await confirmDialog('大会を削除します', `「${t.name}」のチーム・日程・結果がすべて消えます。元に戻せません。`, '削除する', true))) return;
          if (await run(() => api('DELETE', `/api/admin/tournaments/${id}`), '削除しました')) navigate('/admin');
        } }, 'この大会を削除'));
    form.hidden = true;
    const period = [t.date, t.end_date && t.end_date !== t.date ? t.end_date : null].filter(Boolean).join(' 〜 ');
    const btn = h('button', { class: 'btn btn-block', type: 'button', onclick: () => { form.hidden = !form.hidden; btn.textContent = form.hidden ? '大会情報を編集' : '閉じる'; } }, '大会情報を編集');
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '6px' } }, '大会情報'),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, [period || '日付未設定', t.venue].filter(Boolean).join('　')),
      va.addr ? h('p', { class: 'muted small', style: { marginTop: '-4px' } }, `${va.zip ? `〒${va.zip}　` : ''}${va.addr}`) : null,
      mapUrl(t) ? h('a', { class: 'btn btn-sm map-btn', href: mapUrl(t), target: '_blank', rel: 'noopener', style: { marginBottom: '8px' } }, icon('pin'), 'Googleマップで開く') : null,
      btn, form);
  }

  // ----- 日程の削除 -----

  async function deleteSchedule(cat) {
    const results = cat.matches.filter((m) => m.status !== 'none').length;
    const ok = await confirmDialog(`${cat.name}の日程を削除します`,
      `${cat.matches.length}試合の日程を削除します。チームと組み分けは残るので、「組み分け・日程」から日程を作り直せます。${results ? `　※結果が入っている試合が${results}試合あります。結果も削除され、元に戻せません。` : ''}`,
      '日程を削除する', true);
    if (!ok) return;
    if (await run(() => api('DELETE', `/api/admin/categories/${cat.id}/schedule${results ? '?force=1' : ''}`), '日程を削除しました')) await reload();
  }

  // ----- 大会要項・大会のコピー -----

  function outlinePanel(t) {
    const settings = t.settings || {};
    const outline = settings.outline || defaultOutline(t);
    return h('section', { class: 'panel' },
      h('h2', { style: { marginBottom: '6px' } }, '大会要項'),
      h('p', { class: 'muted small', style: { marginTop: 0 } }, settings.outline ? `見出し${(settings.outline.sections || []).length}件を登録済み` : 'まだ作成していません（サンプルの項目から始められます）'),
      h('div', { class: 'stack' },
        h('button', { class: 'btn btn-block', type: 'button', onclick: () => openOutlineEditor({ t, categories: data.categories, outline, target: { kind: 'tournament', id },
          onSave: async (o) => { const r = await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { outline: o } })); if (r) await reload(); return !!r; } }) }, '要項を作成・編集'),
        h('button', { class: 'btn btn-block', type: 'button', onclick: () => openOutlineDialog(data.tournament, data.categories, outline) }, '要項をPDFで出力'),
        h('button', { class: 'btn btn-block btn-ghost', type: 'button', onclick: () => openPresetList({ t, categories: data.categories, onApply: () => reload() }) }, '要項のプリセットを管理'),
        isViewer() ? null : h('button', { class: 'btn btn-block btn-ghost', type: 'button', onclick: () => openCopyDialog(t, navigate) }, 'この大会をコピーして新規作成')));
  }

  // ----- 忘れ物 -----

  // 忘れ物：横の欄には件数とボタンだけ。一覧は別の画面（ポップアップ）で開く（数が多くなっても欄が長くならないように）
  // スマホなど幅の狭い画面：試合の画面（ダッシュボード・結果など）を先に出し、大会の設定・共有・忘れ物などは下にたたむ
  function foldAside(aside) {
    if (!window.matchMedia('(max-width: 959px)').matches) return aside;
    const key = `a:${id}:aside`;
    const d = h('details', { class: 'aside-fold no-print', open: !!store.get(key, false), ontoggle: (e) => store.set(key, e.target.open) },
      h('summary', null, isOp() ? '共有・忘れ物など' : '大会の設定・共有・忘れ物など'), aside);
    return d;
  }

  function lostPanel() {
    const list = data.lost || [];
    const open = list.filter((x) => x.status === 'open').length;
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '忘れ物'), open ? h('span', { class: 'tag alert' }, `告知中 ${open}`) : null, h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editLost(null) }, '＋ 登録')),
      list.length ? h('button', { class: 'btn btn-block', type: 'button', onclick: openLostList }, `忘れ物の一覧を開く（${list.length}件）`)
        : h('p', { class: 'muted small', style: { margin: 0 } }, '登録すると、閲覧ページに忘れ物のお知らせが表示されます。'));
  }

  function openLostList() {
    const box = h('div');
    let filter = 'open';
    const draw = () => {
      const all = data.lost || [];
      const nOpen = all.filter((x) => x.status === 'open').length;
      const list = all.filter((x) => filter === 'all' || (filter === 'open' ? x.status === 'open' : x.status !== 'open'));
      mount(box,
        h('div', { class: 'chips', style: { marginBottom: '8px' } }, [['open', `告知中（${nOpen}）`], ['done', `返却済み（${all.length - nOpen}）`], ['all', `すべて（${all.length}）`]].map(([k, l]) =>
          h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(filter === k), onclick: () => { filter = k; draw(); } }, l))),
        list.length ? h('div', { class: 'lost-admin lost-grid' }, list.map((it) => h('div', { class: `lost-a${it.status === 'open' ? '' : ' done'}` },
          it.img ? h('img', { src: it.img, alt: '' }) : h('div', { class: 'lost-noimg' }, icon('bag')),
          h('div', { class: 'lost-a-body' },
            h('div', { class: 'lost-a-note' }, it.note),
            h('div', { class: 'row', style: { gap: '4px' } },
              h('span', { class: `tag ${it.status === 'open' ? 'alert' : 'done'}` }, it.status === 'open' ? '告知中' : '返却済み'),
              h('span', { class: 'spacer' }),
              ro() ? null : h('button', { class: 'link-btn', type: 'button', onclick: async () => {
                if (await run(() => api('PATCH', `/api/admin/lost/${it.id}`, { status: it.status === 'open' ? 'returned' : 'open' }), it.status === 'open' ? '返却済みにしました' : '告知に戻しました')) { await reload(); draw(); }
              } }, it.status === 'open' ? '返却済みにする' : '告知に戻す'),
              ro() ? null : h('button', { class: 'link-btn', type: 'button', onclick: () => editLost(it, draw) }, '編集'))))))
          : h('p', { class: 'empty' }, filter === 'open' ? '告知中の忘れ物はありません' : '該当する忘れ物はありません'));
    };
    draw();
    modal({ title: '忘れ物の一覧', content: box, actions: [
      ...(ro() ? [] : [{ label: '＋ 登録', onClick: async () => { editLost(null, draw); return true; } }]),
      { label: '閉じる', kind: 'btn-primary' }] });
  }

  function editLost(it, after) {
    const f = { note: it ? it.note : '', image: undefined };
    const prev = h('div', { class: 'sp-preview' });
    const drawPrev = () => mount(prev, f.image ? h('img', { src: f.image, alt: '' }) : it && it.img && f.image !== null ? h('img', { src: it.img, alt: '' }) : h('span', { class: 'muted small' }, '写真は任意です'));
    drawPrev();
    modal({
      title: it ? '忘れ物を編集' : '忘れ物を登録',
      content: h('div', { class: 'stack' },
        h('div', null, h('span', { class: 'small', style: { fontWeight: 700, color: 'var(--ink-2)' } }, '写真'), prev,
          h('div', { class: 'row' },
            h('input', { type: 'file', accept: 'image/*', 'aria-label': '忘れ物の写真', onchange: async (e) => { const v = await run(() => resizePhoto(e.target.files[0])); if (v) { f.image = v; drawPrev(); } } }),
            it && it.img ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.image = null; drawPrev(); } }, '写真を外す') : null)),
        h('label', { class: 'field' }, h('span', null, '申し送り事項'), (() => { const a = h('textarea', { rows: 4, placeholder: '例：Bコート横のベンチに黒いすね当て（片方）。本部でお預かりしています。', oninput: (e) => { f.note = e.target.value; } }); a.value = f.note; return a; })()),
        it ? h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: async () => {
          if (!(await confirmDialog('この忘れ物を削除します', '閲覧ページからも消えます。', '削除する', true))) return;
          [...document.querySelectorAll('.modal-back')].pop()?.remove();
          if (await run(() => api('DELETE', `/api/admin/lost/${it.id}`), '削除しました')) { await reload(); if (after) after(); }
        } }, 'この忘れ物を削除') : null),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: it ? '保存' : '登録して告知', kind: 'btn-primary', onClick: async () => {
        const body = { note: f.note };
        if (f.image !== undefined) body.image = f.image;
        const r = it ? await run(() => api('PATCH', `/api/admin/lost/${it.id}`, body), '保存しました')
          : await run(() => api('POST', `/api/admin/tournaments/${id}/lost`, body), '登録しました。閲覧ページに表示されます');
        if (!r) return true;
        await reload();
        if (after) after();
      } }],
    });
  }

  // ----- 駐車券 -----

  function parkingPanel(t) {
    const p = { enabled: false, title: '駐車証', place: '', valid: '', perTeam: 1, note: '', ...((t.settings || {}).parking || {}) };
    const firstCat = data.categories.find((c) => c.teams.length);
    return h('details', { class: 'panel', open: p.enabled ? true : null },
      h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '駐車券', p.enabled ? h('span', { class: 'tag done', style: { marginLeft: '8px' } }, '発行中') : null),
      h('div', { class: 'stack', style: { marginTop: '10px' } },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.enabled, onchange: (e) => { p.enabled = e.target.checked; } }), '駐車券を発行する（保護者が自チームの駐車券をPDFで出せます）'),
        h('label', { class: 'field' }, h('span', null, '表題'), h('input', { type: 'text', value: p.title, oninput: (e) => { p.title = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, '駐車場所'), h('input', { type: 'text', value: p.place, placeholder: '例：グラウンド横 第2駐車場', oninput: (e) => { p.place = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, '有効期間（空欄なら開催期間）'), h('input', { type: 'text', value: p.valid, placeholder: printPeriod(t), oninput: (e) => { p.valid = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, '1チームあたりの枚数'), h('input', { type: 'number', min: 1, max: 10, value: p.perTeam, oninput: (e) => { p.perTeam = Number(e.target.value); } })),
        h('label', { class: 'field' }, h('span', null, '注意書き'), (() => { const a = h('textarea', { rows: 3, placeholder: '例：各チーム2台までとなります。その他の車は一般駐車場（有料）をご利用ください。', oninput: (e) => { p.note = e.target.value; } }); a.value = p.note; return a; })()),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async () => { if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { parking: p } }), '保存しました')) await reload(); } }, '保存'),
          firstCat ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => printParking({ ...data.tournament, parking: p }, firstCat, firstCat.teams[0]) }, '見本をPDFで確認') : null)));
  }

  // ----- スポンサー -----

  function sponsorPanel() {
    const list = data.sponsors || [];
    const move = async (i, d) => {
      const ids = list.map((x) => x.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      if (await run(() => api('POST', `/api/admin/tournaments/${id}/sponsors/order`, { ids }))) await reload();
    };
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'スポンサー'), h('span', { class: 'muted small' }, `${list.length}件`), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editSponsor(null) }, '＋ 追加')),
      list.length ? h('div', { class: 'sp-list' }, list.map((sp, i) => h('div', { class: `sp-item${sp.active ? '' : ' off'}` },
        h('img', { class: 'sp-thumb', src: sp.img, alt: sp.name, loading: 'lazy' }),
        h('div', { class: 'sp-row' },
          h('strong', null, sp.name), sp.active ? null : h('span', { class: 'tag' }, '非表示'), h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '上へ', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '下へ', disabled: i === list.length - 1, onclick: () => move(i, 1) }, '↓')),
        h('div', { class: 'sp-stat' },
          h('span', { class: 'sp-count' }, 'クリック ', h('strong', null, `${sp.clicks}回`), h('span', { class: 'muted' }, `（今日 ${sp.clicksToday}回）`)),
          h('span', { class: 'sp-actions' },
            h('button', { class: 'link-btn', type: 'button', onclick: () => clickHistory(sp) }, '日別の回数'),
            h('button', { class: 'link-btn', type: 'button', onclick: () => editSponsor(sp) }, '編集')))))) :
        h('p', { class: 'muted small', style: { margin: 0 } }, 'バナー画像とリンク先を登録すると、閲覧ページとPDFに表示されます。'));
  }

  function editSponsor(sp) {
    const f = { name: sp ? sp.name : '', url: sp ? sp.url : 'https://', image: null, active: sp ? !!sp.active : true };
    const preview = h('div', { class: 'sp-preview' });
    const drawPreview = () => mount(preview, f.image || sp ? h('img', { src: f.image || sp.img, alt: '' }) : h('span', { class: 'muted small' }, '横4：縦1の画像（例：1200×300）がきれいに表示されます'));
    drawPreview();
    modal({
      title: sp ? 'スポンサーを編集' : 'スポンサーを追加',
      content: h('div', { class: 'stack' },
        h('label', { class: 'field' }, h('span', null, 'スポンサー名'), h('input', { type: 'text', value: f.name, placeholder: '例: さくらスポーツ', oninput: (e) => { f.name = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, 'リンク先URL'), h('input', { type: 'text', inputmode: 'url', value: f.url, oninput: (e) => { f.url = e.target.value.trim(); } })),
        h('div', null, h('span', { class: 'small', style: { fontWeight: 700, color: 'var(--ink-2)' } }, 'バナー画像'), preview,
          h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'バナー画像', onchange: async (e) => {
            const v = await run(() => resizeBanner(e.target.files[0]));
            if (v) { f.image = v; drawPreview(); }
          } })),
        sp ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.active, onchange: (e) => { f.active = e.target.checked; } }), '閲覧ページとPDFに表示する') : null,
        sp ? h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: async () => {
          if (!(await confirmDialog(`${sp.name}を削除します`, 'クリック数の記録も消えます。', '削除する', true))) return;
          document.querySelector('.modal-back')?.remove();
          if (await run(() => api('DELETE', `/api/admin/sponsors/${sp.id}`), '削除しました')) await reload();
        } }, 'このスポンサーを削除') : null),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
        if (!sp && !f.image) { toast('バナー画像を選んでください', true); return true; }
        const r = sp
          ? await run(() => api('PATCH', `/api/admin/sponsors/${sp.id}`, f), '保存しました')
          : await run(() => api('POST', `/api/admin/tournaments/${id}/sponsors`, f), '追加しました');
        if (!r) return true;
        await reload();
      } }],
    });
  }

  async function clickHistory(sp) {
    const r = await run(() => api('GET', `/api/admin/sponsors/${sp.id}/clicks`));
    if (!r) return;
    const max = Math.max(1, ...r.days.map((x) => x.count));
    modal({
      title: `${sp.name}のクリック数`,
      content: r.days.length ? h('div', { class: 'stack' },
        h('p', { class: 'muted small', style: { margin: 0 } }, `合計 ${sp.clicks}回。同じ人が30秒以内に何度押しても1回と数えます。`),
        h('div', { class: 'sp-days' }, r.days.map((x) => h('div', { class: 'sp-day' },
          h('span', null, formatDate(x.day)), h('span', { class: 'bar' }, h('i', { style: { width: `${Math.round((x.count / max) * 100)}%` } })), h('strong', null, `${x.count}回`))))) :
        h('p', null, 'まだクリックされていません。'),
      actions: [{ label: '閉じる', kind: 'btn-ghost' }],
    });
  }

  async function getTemplates() {
    if (!templates) templates = (await api('GET', '/api/admin/templates')).templates;
    return templates;
  }

  async function addCategory() {
    const tpls = await run(getTemplates) || [];
    const used = new Set(data.categories.map((c) => c.name));
    const name = h('select', null, CATEGORY_NAMES.map((n) => h('option', { value: n, selected: !used.has(n) && n === CATEGORY_NAMES.find((x) => !used.has(x)) }, n)));
    const tpl = h('select', null, h('option', { value: '' }, '使わない'), tpls.map((x) => h('option', { value: x.id }, x.name)));
    modal({
      title: 'カテゴリを追加',
      content: h('div', { class: 'stack' },
        h('label', { class: 'field' }, h('span', null, 'カテゴリ'), name),
        h('label', { class: 'field' }, h('span', null, '形式テンプレート'), tpl)),
      actions: [
        { label: 'キャンセル', kind: 'btn-ghost' },
        { label: '追加', kind: 'btn-primary', onClick: async () => {
          const config = tpl.value ? tpls.find((x) => x.id === tpl.value).config : {};
          const r = await run(() => api('POST', `/api/admin/tournaments/${id}/categories`, { name: name.value, config }), 'カテゴリを追加しました');
          if (r) { st.catId = r.id; store.set(`a:${id}:cat`, r.id); st.sub = 'settings'; await reload(); }
        } },
      ],
    });
  }

  // ----- カテゴリ -----

  // カテゴリの帯の「更新」ボタン（関係者の仮登録などを読み込む）
  function refreshInline() {
    const b = refreshButton(refreshNow);
    b.classList.remove('refresh-fab'); b.classList.add('btn', 'btn-sm', 'refresh-inline');
    return b;
  }

  function categoryView(t, cat, editable) {
    const subs = isOp() ? [['dash', 'ダッシュボード'], ['schedule', '日程'], ['results', '結果'], ['standings', '順位'], ['closing', '閉会の確認'], ['notices', `お知らせ${noticeN()}`], simple() ? null : ['fees', '参加費']].filter(Boolean)
      : [['dash', 'ダッシュボード'], ['settings', '設定'], ['teams', `チーム（${cat.teams.length}）`], ['schedule', '組み分け・日程'], ['results', '結果'], ['standings', '順位'], isViewer() ? null : ['closing', '閉会の確認'], isViewer() ? null : ['notices', `お知らせ${noticeN()}`], isViewer() || simple() ? null : ['fees', '参加費']].filter(Boolean);
    if (simple() && st.sub === 'fees') st.sub = 'dash';
    const pending = cat.matches.filter((m) => m.status === 'provisional').length;
    const idx = data.categories.findIndex((c) => c.id === cat.id);
    const FORMAT = { league: 'リーグ戦', knockout: 'トーナメント', league_knockout: 'リーグ戦＋トーナメント' };
    const markDirty = () => { if (st.sub === 'settings') st.dirty = cat.id; };
    return h('div', { class: `cat-scope${data.categories.length === 1 ? ' one-cat' : ''}`, style: `--cat:${ageColor(cat.name, idx)}` },
      h('div', { class: 'cat-bar no-print' },
        h('div', { class: 'cat-bar-head' },
          h('span', { class: 'cat-bar-name' }, cat.name),
          h('span', { class: 'cat-bar-label' }, isOp() ? 'の運営' : 'を編集中'),
          h('span', { class: 'cat-bar-meta' }, `${FORMAT[cat.config.format] || ''}　${cat.teams.length}チーム`),
          h('span', { class: 'spacer' }),
          refreshInline(),
          simple() ? null : h('button', { class: 'btn btn-sm btn-accent', type: 'button', onclick: () => openSnsChooser(data.tournament, data.categories, cat.id, { canPhoto: !isOp() }) }, 'SNS画像'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openPrintDialog(data.tournament, data.categories, cat.id) }, icon('share'), 'PDFで出力')),
        h('div', { class: 'chips cat-tabs' }, subs.map(([k, label]) =>
          h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(st.sub === k), onclick: async () => {
            if (k === st.sub || !(await leaveSettings())) return;
            st.sub = k; store.set(`a:${id}:sub`, k); st.moveSel = null; render();
          } },
            label, k === 'results' && pending ? h('span', { class: 'tag alert', style: { marginLeft: '6px' } }, pending) : null)))),
      !isOp() && !lockHere() && ['settings', 'teams', 'schedule'].includes(st.sub) ? lockBanner(t) : null,
      h('div', { style: { marginTop: '8px' }, oninput: markDirty, onchange: markDirty },
        st.sub === 'settings' && isLocked() && !ro() ? h('div', { class: 'row', style: { justifyContent: 'flex-end', marginBottom: '8px' } },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => applyTemplate(null, null) }, 'テンプレートの管理（公開・名前変更・削除）')) : null,
        st.sub === 'dash' ? dashView(t, cat)
        : st.sub === 'settings' ? h('fieldset', { class: `lockable${ro() ? ' ro' : ''}`, disabled: isLocked() }, settingsView(t, cat, editable))
          : readOnly(st.sub === 'teams' ? teamsView(t, cat, editable)
            : st.sub === 'schedule' ? scheduleTab(t, cat, editable)
              : st.sub === 'results' ? resultsTab(t, cat)
                : st.sub === 'fees' ? feeTab(t)
                : st.sub === 'closing' ? closingTab(t, cat)
                : st.sub === 'notices' ? noticesTab(t)
                  : standingsTab(t, cat))));
  }

  // ----- 閉会の確認・お知らせ -----
  function noticeN() { const n = (data.notices || []).filter((x) => x.status !== 'off').length; return n ? `（${n}）` : ''; }
  async function noticeFromText(t, text) {
    if (await run(() => api('POST', `/api/admin/tournaments/${t.id}/notices`, { text }), 'お知らせに追加しました（保護者の画面のいちばん上に出ます）')) { st.sub = 'notices'; store.set(`a:${id}:sub`, 'notices'); await reload(); }
  }
  var closingEl;
  function closingTab(t, cat) {
    if (!closingEl || closingEl.ver !== data) { closingEl = closingView(t, data.categories, { onInput: () => { st.sub = 'results'; store.set(`a:${id}:sub`, 'results'); render(); } }); closingEl.ver = data; }
    return h('div', { class: 'stack' },
      h('div', { class: 'dash-grid' }, data.categories.map((c) => { const a = awardsCard(c, { t, onInput: () => { st.sub = 'results'; render(); } }); if (a && data.categories.length > 1) a.querySelector('h3').prepend(`${c.name}　`); return a; })),
      h('section', { class: 'panel' }, h('h2', { style: { marginTop: 0 } }, '閉会の確認（チームごと）'), closingEl));
  }
  function noticesTab(t) {
    return h('div', { class: 'stack' },
      h('section', { class: 'panel' }, h('h2', { style: { marginTop: 0 } }, 'お知らせ（保護者・コーチの画面のいちばん上）'),
        noticesPanel(t, data.notices, () => reload(), { pickTemplate: (cb) => pickTemplate({ ...t, notices: data.notices }, cb, { cats: data.categories, outline: (t.settings || {}).outline }) })),
      h('section', { class: 'panel' }, h('h2', { style: { marginTop: 0 } }, 'LINEで送る文'),
        h('p', { class: 'muted small' }, '大会要項から「会場でのお願い」「結果の報告方法」「レギュレーション」の文を作り、ボタン1つでLINEに送れます。大会をまたいで使う文は、定型文として登録もできます。'),
        h('button', { class: 'btn btn-line', type: 'button', onclick: () => openTemplates({ ...t, notices: data.notices }, { cats: data.categories, outline: (t.settings || {}).outline, onNotice: (text) => noticeFromText(t, text) }) }, 'LINEで送る文を開く')));
  }

  // ----- 参加費・領収書（大会全体。カテゴリをまたいで1つの画面） -----
  var feeEl; // var：参加費のタブを開いたまま読み込んだとき、この行より先に表示が呼ばれても使えるように
  function feeTab(t) {
    if (!feeEl) {
      const holder = h('div', { class: 'fee-holder' }, h('p', { class: 'muted' }, '読み込んでいます…'));
      import('./web-fee.js').then(({ feeView }) => mount(holder, feeView({ tid: id, tournament: t, canSettings: !isOp() && !ro() })));
      feeEl = holder;
    }
    return feeEl;
  }

  // ----- 設定 -----

  function settingsView(t, cat, editable) {
    const f = JSON.parse(JSON.stringify(cat.config));
    let name = cat.name;
    // 未保存の判定は「設定の中身」を比べて行う（ボタンでの変更も見逃さない）。基準は最初の描画の後に記録する
    const form = { catId: cat.id, snap: () => JSON.stringify({ f, name }), base: null };
    st.form = form;
    const box = h('div');
    const num = (key, label, opts = {}) => h('label', { class: 'field' }, h('span', null, label),
      h('input', { type: 'number', min: opts.min ?? 0, max: opts.max ?? 240, inputmode: 'numeric', value: f[key], oninput: (e) => { f[key] = Number(e.target.value); drawSummary(); } }));
    const time = (key, label) => h('label', { class: 'field' }, h('span', null, label),
      h('input', { type: 'time', value: toHHMM(f[key]), oninput: (e) => { if (e.target.value) { f[key] = fromHHMM(e.target.value); drawSummary(); } } }));
    const summary = h('p', { class: 'notice' });
    const describe = (x) => {
      const n = x.periods || 2;
      const len = x.halfMinutes * n + (n > 1 ? x.halftimeMinutes * (n - 1) : 0);
      const body = n === 1 ? `試合${x.halfMinutes}分`
        : n === 2 ? `前半${x.halfMinutes}分＋ハーフタイム${x.halftimeMinutes}分＋後半${x.halfMinutes}分`
          : `${x.halfMinutes}分×${n}ピリオド＋休憩${x.halftimeMinutes}分×${n - 1}`;
      return `${body}＋試合間隔${f.intervalMinutes}分＝${len + f.intervalMinutes}分`;
    };
    // コートの優先順位（決勝の重要な試合から、上のコートを使う）
    const courtPriorityPanel = () => {
      const n = Math.max(1, Number(f.courts) || 1);
      const pr = (f.courtPriority || []).filter((x) => x < n);
      for (let i = 0; i < n; i++) if (!pr.includes(i)) pr.push(i);
      f.courtPriority = pr;
      const nm = (i) => (f.courtNames && f.courtNames[i]) || `${String.fromCharCode(65 + i)}コート`;
      const move = (i, d) => { [pr[i], pr[i + d]] = [pr[i + d], pr[i]]; draw(); };
      return h('div', { class: 'court-prio' },
        h('div', { class: 'small', style: { fontWeight: 700, color: 'var(--ink-2)' } }, 'コートの優先順位'),
        h('p', { class: 'muted small', style: { margin: '2px 0 6px' } }, f.format === 'league' ? 'リーグ戦のみのカテゴリでは使いません。' : '決勝トーナメントでは、同じ時間帯の中で重要な試合（上位の段・決勝・順位決定戦）から順に、上のコートを使います。変えた後は日程を作り直すと反映されます。'),
        h('ol', { class: 'court-prio-list' }, pr.map((c, i) => h('li', null,
          h('span', { class: 'cp-no' }, i + 1), h('span', { class: 'cp-name' }, nm(c)), i === 0 ? h('span', { class: 'tag done' }, '決勝などに優先') : null,
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `${nm(c)}を上へ`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `${nm(c)}を下へ`, disabled: i === pr.length - 1, onclick: () => move(i, 1) }, '↓')))));
    };
    const koOn = () => f.format === 'league_knockout' && f.koTiming && f.koTiming.enabled;
    const drawSummary = () => {
      // null をそのまま渡すと「null」という文字が表示されるため、表示する行だけを渡す
      summary.replaceChildren(...[
        h('div', null, `${koOn() ? '予選の1試合の枠' : '1試合の枠'}：${describe(f)}`),
        koOn() ? h('div', null, `決勝トーナメントの1試合の枠：${describe(f.koTiming)}`) : null,
      ].filter(Boolean));
    };
    // 予選と決勝トーナメントの間にあける時間（昼休憩とは別。同じ日に予選の後に決勝が続くときだけ）
    const gapBlock = () => {
      if (f.format !== 'league_knockout') return null;
      const gapBox = h('div');
      const drawGap = () => mount(gapBox,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: (f.koGapMinutes || 0) > 0, onchange: (e) => { f.koGapMinutes = e.target.checked ? (f.koGapMinutes || 15) : 0; drawGap(); } }),
          '予選リーグと決勝トーナメントの間を少しあける'),
        (f.koGapMinutes || 0) > 0 ? h('div', { class: 'stack', style: { gap: '6px' } },
          h('div', { class: 'chips' }, [5, 10, 15, 20, 30].map((v) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(f.koGapMinutes === v), onclick: () => { f.koGapMinutes = v; drawGap(); } }, `${v}分`)),
            h('label', { class: 'field gap-min' }, h('span', { class: 'sr-only' }, 'あける時間（分）'), h('input', { type: 'number', min: 1, max: 240, inputmode: 'numeric', value: f.koGapMinutes, 'aria-label': 'あける時間（分）',
              oninput: (e) => { f.koGapMinutes = Math.max(0, Math.min(240, Number(e.target.value) || 0)); } }))),
          h('p', { class: 'gap-example' }, `例：予選の最後の試合が 11:40 に終わり、試合間隔が${f.intervalMinutes ?? 5}分なら、決勝トーナメントの最初の試合は ${toHHMM(11 * 60 + 40 + (Number(f.intervalMinutes) || 0) + (f.koGapMinutes || 0))} に始まります（試合間隔＋${f.koGapMinutes}分）。`)) : null,
        h('p', { class: 'muted small', style: { margin: '4px 0 0' } }, '組み合わせの確認や、会場・コートの切り替えのための時間です。昼休憩の設定とは別に使えます。決勝トーナメントが翌日の朝から始まるときは、あけません。'));
      drawGap();
      return h('div', { class: 'gap-block' }, h('h3', null, '予選と決勝トーナメントの間'), gapBox);
    };
    // 決勝トーナメントの試合時間（予選と違う場合）
    const koPanel = () => {
      if (f.format !== 'league_knockout') return null;
      f.koTiming = f.koTiming || { enabled: false, periods: 2, halfMinutes: 15, halftimeMinutes: 5 };
      const k = f.koTiming;
      const kn = (key, label, max) => h('label', { class: 'field' }, h('span', null, label),
        h('input', { type: 'number', min: key === 'halfMinutes' ? 1 : 0, max, inputmode: 'numeric', value: k[key], oninput: (e) => { k[key] = Number(e.target.value); drawSummary(); } }));
      return h('div', { class: 'ko-timing' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!k.enabled, onchange: (e) => { k.enabled = e.target.checked; draw(); } }), '決勝トーナメントは試合時間を変える'),
        k.enabled ? h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, '決勝の試合の形'), h('select', { onchange: (e) => { k.periods = Number(e.target.value); draw(); } },
            [[2, '前後半'], [1, 'ハーフなし'], [3, '3ピリオド']].map(([v, l]) => h('option', { value: v, selected: k.periods === v }, l)))),
          kn('halfMinutes', k.periods === 1 ? '決勝の試合時間（分）' : k.periods === 2 ? '決勝の前後半（各・分）' : '決勝の1ピリオド（分）', 90),
          k.periods > 1 ? kn('halftimeMinutes', k.periods === 2 ? '決勝のハーフタイム（分）' : '決勝のピリオド間の休憩（分）', 30) : null) : null);
    };
    drawSummary();

    const draw = () => mount(box,
      h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '12px' } }, '基本'),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, 'カテゴリ'), h('select', { onchange: (e) => { name = e.target.value; } },
            CATEGORY_NAMES.map((n) => h('option', { value: n, selected: n === name }, n)))),
          time('startTime', '第1試合の開始'),
          h('label', { class: 'field' }, h('span', null, '試合の形'), h('select', { onchange: (e) => { f.periods = Number(e.target.value); draw(); } },
            [[2, '前後半'], [1, 'ハーフなし'], [3, '3ピリオド']].map(([v, l]) => h('option', { value: v, selected: (f.periods || 2) === v }, l)))),
          num('halfMinutes', (f.periods || 2) === 1 ? '試合時間（分）' : (f.periods || 2) === 2 ? '前後半（各・分）' : '1ピリオド（分）', { min: 1, max: 90 }),
          (f.periods || 2) > 1 ? num('halftimeMinutes', (f.periods || 2) === 2 ? 'ハーフタイム（分）' : 'ピリオド間の休憩（分）', { max: 30 }) : null,
          num('intervalMinutes', '試合間隔（分）', { max: 60 }),
          num('courts', 'コート数', { min: 1, max: 12 }),
          f.format !== 'knockout' ? h('label', { class: 'field' }, h('span', null, '予選リーグのコートの割り振り'), h('select', { onchange: (e) => { f.leagueCourtMode = e.target.value; } },
            [['auto', 'おまかせ（空いているコートに詰める）'], ['block', 'ブロックごと（組ごとにコートを決めて交互に）']].map(([v, l]) => h('option', { value: v, selected: (f.leagueCourtMode || 'auto') === v }, l)))) : null,
          h('label', { class: 'field' }, h('span', null, '連戦を避ける'), h('select', { onchange: (e) => { f.minRestSlots = Number(e.target.value); } },
            [[0, '避けない'], [1, '1試合分は休む'], [2, '2試合分は休む']].map(([v, l]) => h('option', { value: v, selected: f.minRestSlots === v }, l))))),
        h('label', { class: 'field', style: { marginTop: '12px' } }, h('span', null, 'コート名（カンマ区切り・空欄なら Aコート, Bコート…）'),
          h('input', { type: 'text', value: (f.courtNames || []).join(', '), placeholder: '例: 第1コート, 第2コート', oninput: (e) => { f.courtNames = e.target.value.split(/[,、]/).map((s) => s.trim()).filter(Boolean); } })),
        courtPriorityPanel(),
        koPanel(),
        h('div', { style: { marginTop: '12px' } }, (drawSummary(), summary))),
      h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '8px' } }, f.format === 'league_knockout' ? '休憩（昼休憩・予選と決勝の間）' : '昼休憩'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.lunchEnabled, onchange: (e) => { f.lunchEnabled = e.target.checked; draw(); } }), '昼休憩をとる'),
        f.lunchEnabled ? h('div', { class: 'grid-form' },
          time('lunchStart', '昼休憩の開始めやす'),
          num('lunchMinutes', '昼休憩（分）', { max: 180 }),
          num('minLunchMinutes', '短縮時の最低（分）', { max: 180 })) : null,
        f.lunchEnabled ? h('p', { class: 'muted small', style: { marginBottom: 0 } }, '開始めやすの時刻をまたぐ試合は、昼休憩の後に回します。当日の遅れで昼休憩を短くするときも、最低の時間は残します。') : null,
        gapBlock()),
      h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '12px' } }, '形式'),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', null, '形式'), h('select', { onchange: (e) => { f.format = e.target.value; draw(); } },
            Object.entries(FORMAT_LABEL).map(([v, l]) => h('option', { value: v, selected: f.format === v }, l)))),
          f.format !== 'knockout' ? num('groups', '組の数', { min: 1, max: 26 }) : null,
          f.format === 'knockout' ? h('label', { class: 'field', style: { gridColumn: 'span 2' } }, h('span', null, '順位の決め方'), h('select', { onchange: (e) => { f.rankMode = e.target.value; } },
            Object.entries(RANK_LABEL).map(([v, l]) => h('option', { value: v, selected: f.rankMode === v }, l)))) : null),
        f.format === 'league_knockout' ? knockoutPlanPanel(f, cat, draw) : null,
        f.format !== 'knockout' ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.showStandings, onchange: (e) => { f.showStandings = e.target.checked; } }), '閲覧ページに順位表を表示する') : null,
        h('p', { class: 'muted small' }, '形式・組の数・コート数を変えた場合は「組み分け・日程」で日程を作り直してください。')),
      dayPanel(f, cat, t, draw),
      f.format !== 'knockout' ? h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '4px' } }, '勝点が並んだときの判定順'),
        h('p', { class: 'muted small', style: { marginTop: 0 } }, '勝点は 勝ち3・引き分け1・負け0 です。上から順に比べます。'),
        tiebreakEditor(f, draw),        h('div', { class: 'grid-form', style: { marginTop: '12px' } },
          h('label', { class: 'field' }, h('span', null, '不戦勝のスコア（勝ち）'), h('input', { type: 'number', min: 0, max: 20, value: f.forfeitScore[0], oninput: (e) => { f.forfeitScore[0] = Number(e.target.value); } })),
          h('label', { class: 'field' }, h('span', null, '不戦勝のスコア（負け）'), h('input', { type: 'number', min: 0, max: 20, value: f.forfeitScore[1], oninput: (e) => { f.forfeitScore[1] = Number(e.target.value); } })))) : null,
      h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
          // 試合時間や開始時刻を変えたとき：当日の時間の調整が消えないように、時刻の扱いを選ぶ
          const TIMING = ['startTime', 'periods', 'halfMinutes', 'halftimeMinutes', 'intervalMinutes', 'koGapMinutes', 'lunchEnabled', 'lunchStart', 'lunchMinutes', 'extraDays', 'koTiming'];
          const timingChanged = cat.matches.length && TIMING.some((k) => JSON.stringify(f[k]) !== JSON.stringify(cat.config[k]));
          const manual = cat.matches.some((m) => m.time_changed);
          let keepTimes = false;
          if (timingChanged && manual && (t.status === 'draft' || t.status === 'published')) {
            const choice = await new Promise((resolve) => modal({
              title: '試合の時刻はどうしますか',
              content: h('p', null, '「時間の調整」などで手で直した時刻があります。設定から全試合の開始時刻を計算し直すと、手で直した時刻は元に戻ります。'),
              actions: [{ label: 'キャンセル', kind: 'btn-ghost', onClick: () => resolve(null) },
                { label: '計算し直す', kind: '', onClick: () => resolve('retime') },
                { label: '時刻はそのまま（設定だけ保存）', kind: 'btn-primary', onClick: () => resolve('keep') }],
              onClose: () => resolve(null),
            }));
            if (!choice) return;
            keepTimes = choice === 'keep';
          }
          const r = await run(() => api('PATCH', `/api/admin/categories/${cat.id}`, { name, config: { ...f, _touched: undefined }, keepTimes }));
          if (r) {
            st.dirty = null; st.form = null;
            toast(r.retimed ? `${cat.name}の設定を保存し、全試合の開始時刻を再計算しました`
              : r.timingChanged ? `${cat.name}の設定を保存しました。組み合わせ済みの試合の時刻は変わりません（時刻を変えるときは「組み分け・日程」の「時間の調整」を使ってください）`
              : `${cat.name}の設定を保存しました`);
            await reload();
          }
        } }, `${cat.name}の設定を保存`),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => saveTemplate(f) }, 'テンプレートとして保存'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => applyTemplate(f, draw) }, 'テンプレートの読み込み・編集'),
        h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: async () => {
          if (!(await confirmDialog(`${cat.name}を削除します`, 'このカテゴリのチーム・日程・結果がすべて消えます。', '削除する', true))) return;
          if (await run(() => api('DELETE', `/api/admin/categories/${cat.id}`), '削除しました')) { st.catId = null; await reload(); }
        } }, 'カテゴリを削除')),
      !editable ? h('p', { class: 'notice', style: { marginTop: '12px' } }, '開催中は、試合時間などを変えても組み合わせ済みの開始時刻は変わりません。当日の時間調整は「結果」または「組み分け・日程」から行ってください。') : null);
    draw();
    drawSummary();
    form.base = form.snap(); // 描画時の自動の補完（開催日など）を含めた状態を基準にする
    return box;
  }

  function saveTemplate(f) {
    const nm = h('input', { type: 'text', placeholder: '例: U10 4組リーグ＋クロス' });
    modal({ title: 'テンプレートとして保存', content: h('label', { class: 'field' }, h('span', null, 'テンプレート名'), nm),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
        const r = await run(() => api('POST', '/api/admin/templates', { name: nm.value, config: f }), 'テンプレートを保存しました');
        templates = null;
        return r ? undefined : true;
      } }] });
  }

  async function applyTemplate(f, redraw) {
    const tpls = await run(getTemplates);
    if (!tpls) return;
    if (!tpls.length) return toast('保存されたテンプレートはありません', true);
    const list = h('div', null, tpls.map((x) => h('div', { class: 'row', style: { padding: '6px 0', borderBottom: '1px solid var(--line)' } },
      h('div', null, h('strong', null, x.name), ' ', sharedBadge(x, async (on) => {
        if (await run(() => api('PATCH', `/api/admin/templates/${x.id}`, { shared: on }), on ? '地域管理者に公開しました' : '非公開にしました')) { templates = null; x.published = on; }
      }), h('div', { class: 'muted small' }, `${FORMAT_LABEL[x.config.format] || ''}　${(x.config.periods || 2) === 1 ? `1本${x.config.halfMinutes}分` : (x.config.periods || 2) === 2 ? `前後半${x.config.halfMinutes}分` : `${x.config.halfMinutes}分×3ピリオド`}`)),
      h('span', { class: 'spacer' }),
      !f ? null : h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => { Object.assign(f, JSON.parse(JSON.stringify(x.config))); dlg.close(); redraw(); toast('読み込みました。「設定を保存」で反映されます'); } }, '読み込む'),
      x.editable === false || !f ? null : h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        if (!(await confirmDialog(`「${x.name}」を上書きします`, '今この画面で設定している内容で、テンプレートを置き換えます。', '上書きする'))) return;
        if (await run(() => api('PATCH', `/api/admin/templates/${x.id}`, { config: f }), '上書きしました')) { templates = null; dlg.close(); }
      } }, '今の設定で上書き'),
      x.editable === false ? null : h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => {
        const nm = h('input', { type: 'text', value: x.name });
        modal({ title: '名前を変更', content: h('label', { class: 'field' }, h('span', null, 'テンプレート名'), nm), actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
          if (await run(() => api('PATCH', `/api/admin/templates/${x.id}`, { name: nm.value }), '変更しました')) { templates = null; dlg.close(); }
        } }] });
      } }, '名前変更'),
      x.editable === false ? null : h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
        if (await run(() => api('DELETE', `/api/admin/templates/${x.id}`), '削除しました')) { templates = null; dlg.close(); }
      } }, '削除'))));
    const dlg = modal({ title: f ? 'テンプレートを読み込む' : 'テンプレートの管理', content: list, actions: [{ label: '閉じる', kind: 'btn-ghost' }] });
  }

  // ----- チーム -----

  function teamsView(t, cat, editable) {
    const bulk = h('textarea', { rows: 6, placeholder: '参加チーム一覧を貼り付け（1行に1チーム）\n例:\nさくらFC（静岡）\nK-WEST.FC2001A（埼玉）\nK-WEST.FC2001B（埼玉）\n青空SC, 東京' });
    const showPref = (data.tournament.settings || {}).teamPref !== 'hide';
    return h('div', null,
      h('fieldset', { class: 'lockable', disabled: isLocked() }, masterSearchPanel(cat)),
      h('fieldset', { class: 'lockable', disabled: isLocked() }, h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '8px' } }, 'まとめて貼り付けて追加'),
        h('p', { class: 'muted small', style: { marginTop: 0 } }, 'Excelや資料の参加チーム一覧をそのまま貼り付けてください。チームマスタと照らし合わせて、名前・都道府県・ロゴを自動で入れます。「チーム名（静岡）」「チーム名, 静岡」のどちらの書き方でも読み取れます。同じクラブのA・Bチームは、組み分けで別の組になります。'),
        bulk,
        h('button', { class: 'btn btn-primary', type: 'button', style: { marginTop: '8px' }, onclick: async () => {
          const rows = bulk.value.split('\n').map(parseLine).filter(Boolean);
          if (!rows.length) return toast('チーム名を貼り付けてください', true);
          const ok = await openTeamReview(cat, rows);
          if (ok) bulk.value = '';
        } }, '照らし合わせて追加'))),
      h('section', { class: 'panel' },
        h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px', marginBottom: '8px' } },
          h('h2', { style: { margin: 0 } }, `登録チーム（${cat.teams.length}）`),
          h('span', { class: 'spacer' }),
          ME && ['super', 'region'].includes(ME.role) && !isViewer() && !isOp() ? h('button', { class: 'btn btn-sm', type: 'button', title: 'この大会のチームのロゴ・都道府県を、チームマスタに反映します（選んだものだけ）', onclick: () => openMasterSync() }, 'マスタへ反映') : null,
          h('label', { class: 'check small', title: '大会全体の設定です。「さくらFC（静岡）」のように名前に書いた都道府県も、外すと表示しなくなります（登録した名前はそのまま）' },
            h('input', { type: 'checkbox', checked: showPref, disabled: ro(), onchange: async (e) => {
              const v = e.target.checked ? 'show' : 'hide';
              if (await run(() => api('PATCH', `/api/admin/tournaments/${id}`, { settings: { teamPref: v } }), v === 'show' ? 'チーム名のあとに都道府県を表示します' : '都道府県を表示しないようにしました')) await reload();
              else e.target.checked = !e.target.checked;
            } }), 'チーム名のあとに都道府県を表示（画面・PDF・SNS画像・保護者の画面）')),
        cat.teams.length ? h('div', { class: 'li-list' }, cat.teams.map((tm) => h('div', { class: 'li' },
          tm.logo ? h('img', { class: 'li-logo', src: tm.logo, alt: '' }) : h('span', { class: 'li-logo empty', 'aria-hidden': 'true' }),
          h('div', { class: 'li-main' },
            h('strong', { class: 'li-name' }, tm.name),
            h('span', { class: 'li-sub' },
              tm.group_label ? h('span', { class: 'tag' }, `${tm.group_label}組`) : null,
              tm.club && tm.club !== (tm.base_name ?? tm.name) ? h('span', { class: 'muted' }, tm.club) : null)),
          h('div', { class: 'li-acts' },
            ro() ? null : h('button', { class: 'btn btn-sm', type: 'button', onclick: () => swapTeam(cat, tm) }, '入れ替え'),
            h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editTeam(tm) }, '編集'),
            h('button', { class: 'btn btn-sm btn-ghost', type: 'button', disabled: isLocked(), onclick: async () => {
              const scheduled = cat.matches.length > 0;
              if (!editable && scheduled) return toast('開催中は日程に入っているチームを削除できません', true);
              if (!(await confirmDialog(`${tm.name}を削除します`, scheduled ? 'このカテゴリの日程は作り直しが必要になります（今の日程は消えます）。' : '削除してよろしいですか。', '削除する', true))) return;
              if (await run(() => api('DELETE', `/api/admin/teams/${tm.id}`), '削除しました')) await reload();
            } }, '削除')))))
          : h('p', { class: 'empty' }, 'まだチームがありません')));
  }

  // ===== チームマスタから探して1チームずつ追加する =====
  var masterCache; // 大会の画面を開いている間は、マスタの一覧を使い回す（var：この行より先に表示が呼ばれても使えるように）
  function masterSearchPanel(cat) {
    // 同じクラブから2チーム以上出るとき：マスタは1つのまま、名前のあとに A・B を付けて分ける
    const st2 = { q: '' };
    const list = h('div', { class: 'ms-list' });
    const input = h('input', { type: 'search', placeholder: 'チーム名の一部で探す（例：さくら、FC春江）', 'aria-label': 'チームマスタを探す', autocomplete: 'off',
      oninput: (e) => { st2.q = e.target.value; draw(); } });
    const key = (n) => String(n || '').normalize('NFKC').replace(/\s/g, '');
    const used = new Set(cat.teams.map((x) => key(x.base_name ?? x.name)));
    // このカテゴリに、そのクラブのチームがもう入っているか（マスタの番号か、名前の頭で見る）
    const sameClub = (m) => cat.teams.filter((x) => {
      const nm = x.base_name ?? x.name;
      const sp = splitSuffix(nm);
      return x.master_id === m.id || key(nm) === key(m.name) || (sp && key(sp.base) === key(m.name));
    });
    const LETTERS = ['A', 'B', 'C', 'D', 'E'];
    const nextLetter = (ex) => {
      const usedL = new Set(ex.map((x) => (splitSuffix(x.base_name ?? x.name) || {}).suffix).filter(Boolean));
      return LETTERS.find((l, i) => i > 0 && !usedL.has(l)) || 'F';
    };
    const add = async (teams, label) => {
      if (await run(() => api('POST', `/api/admin/categories/${cat.id}/teams`, { teams }), `${label}を追加しました`)) {
        if (teams.some((t) => t.newMaster)) masterCache = null; // 新しくマスタに入ったチームも探せるように読み直す
        st2.q = ''; input.value = ''; await reload();
        setTimeout(() => { const el = document.querySelector('.ms-panel input[type=search]'); if (el) el.focus(); }, 50);
      }
    };
    const body = (m, suf) => ({ name: teamName(m, suf), master_id: m.id, prefecture: m.prefecture || null, short_name: m.short_name || null });
    function draw() {
      const q = st2.q.trim();
      if (!masterCache) { mount(list, h('p', { class: 'muted small' }, '読み込んでいます…')); return; }
      if (!q) { mount(list, h('p', { class: 'muted small', style: { margin: 0 } }, `チームマスタ（${masterCache.length}チーム）から探せます。都道府県名でも探せます。`)); return; }
      const k = normKey(q), lk = looseKey(q);
      const hits = masterCache.filter((m) => {
        const n = normKey(m.name);
        return n.includes(k) || (lk.length >= 2 && looseKey(m.name).includes(lk)) || (m.short_name && normKey(m.short_name).includes(k)) || (m.prefecture && m.prefecture.startsWith(q));
      }).slice(0, 30);
      mount(list,
        hits.map((m) => {
          const ex = sameClub(m);
          const nl = nextLetter(ex);
          return h('div', { class: 'li ms-li' },
            masterLogo(m, 32),
            h('div', { class: 'li-main' },
              h('strong', { class: 'li-name' }, m.name),
              h('span', { class: 'li-sub' }, m.prefecture ? h('span', { class: 'tag' }, m.prefecture) : null,
                ex.length ? h('span', { class: 'muted' }, `登録済み：${ex.map((x) => x.base_name ?? x.name).join('・')}`) : null)),
            h('div', { class: 'li-acts' },
              ex.length
                ? h('button', { class: 'btn btn-sm btn-primary', type: 'button', title: `マスタは1つのまま、「${teamName(m, nl)}」として追加します`,
                  onclick: () => add([body(m, nl)], teamName(m, nl)) }, `もう1チーム（${nl}）`)
                : [h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => add([body(m, '')], m.name) }, '追加'),
                  h('button', { class: 'btn btn-sm', type: 'button', title: `「${teamName(m, 'A')}」と「${teamName(m, 'B')}」の2チームを追加します`,
                    onclick: () => add([body(m, 'A'), body(m, 'B')], `${teamName(m, 'A')}・${teamName(m, 'B')}`) }, '2チーム（A・B）')]));
        }),
        !hits.length ? h('p', { class: 'muted small', style: { margin: '0 0 6px' } }, '見つかりませんでした。') : null,
        !ro() && !isOp() && !used.has(key(q)) ? h('div', { class: 'ms-new' },
          h('span', { class: 'small' }, `マスタに無いときは「${q}」を新しく登録できます（マスタにも追加します）。`),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => add([{ name: q, newMaster: true, master_name: q }], q) }, '新しく登録')) : null);
    }
    if (!masterCache) run(() => api('GET', '/api/admin/team-master')).then((r) => { masterCache = r ? r.masters : []; draw(); });
    draw();
    return h('section', { class: 'panel ms-panel' },
      h('h2', { style: { marginBottom: '4px' } }, 'チームマスタから探して追加'),
      h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, '同じクラブから2チーム以上出るときは、マスタは1つのまま、名前のあとに A・B を付けて分けます。［2チーム（A・B）］で2つ同時に、すでに入っているクラブは［もう1チーム］で追加できます。'),
      h('div', { class: 'ms-bar' }, input),
      list);
  }

  // ===== 大会のチーム → チームマスタへ反映（ロゴ・都道府県）=====
  // マスタが空の項目は「埋める」を最初から選んでおく。両方にあって違う項目は、どちらが正しいか分からないので選ばないでおく
  async function openMasterSync() {
    const r = await run(() => api('GET', `/api/admin/tournaments/${id}/master-diff`));
    if (!r) return;
    const logoOf = new Map(data.categories.flatMap((c) => c.teams.map((tm) => [tm.id, tm.logo])));
    const pick = new Map(r.rows.map((x) => [x.team_id, { logo: x.logo === 'fill', pref: x.pref === 'fill', create: false }]));
    const img = (src) => src ? h('img', { src, alt: '', width: 32, height: 32, style: { objectFit: 'contain', borderRadius: '50%', background: 'var(--surface-2)' } }) : h('span', { class: 'muted small' }, 'なし');
    const chk = (x, k, label, disabled) => h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: pick.get(x.team_id)[k], disabled,
      onchange: (e) => { pick.get(x.team_id)[k] = e.target.checked; } }), label);
    const fills = r.rows.filter((x) => x.master && (x.logo === 'fill' || x.pref === 'fill') && x.logo !== 'differ' && x.pref !== 'differ');
    const differs = r.rows.filter((x) => x.master && (x.logo === 'differ' || x.pref === 'differ'));
    const news = r.rows.filter((x) => !x.master);
    const rowEl = (x) => h('div', { class: 'msync-row' },
      h('div', { class: 'msync-name' }, h('strong', null, x.master ? x.master.name : x.new_name), h('span', { class: 'muted small' }, `${x.category}：${x.team_name}`)),
      h('div', { class: 'msync-cmp' },
        h('div', null, h('span', { class: 'msync-k' }, '大会'), img(logoOf.get(x.team_id)), h('span', { class: 'small' }, x.team_pref || '—')),
        x.master ? h('div', null, h('span', { class: 'msync-k' }, 'マスタ'), x.master.has_logo ? masterLogo(x.master, 32) : img(null), h('span', { class: 'small' }, x.master.prefecture || '—')) : null),
      h('div', { class: 'msync-acts' },
        x.master && !x.master.can_edit ? h('span', { class: 'muted small' }, 'このマスタは、登録した地域の管理者か全体管理者だけが変更できます')
          : x.master ? [
            x.logo ? chk(x, 'logo', x.logo === 'fill' ? 'ロゴをマスタに入れる' : '大会のロゴでマスタを上書き') : null,
            x.pref ? chk(x, 'pref', x.pref === 'fill' ? `都道府県（${x.team_pref}）をマスタに入れる` : `都道府県を「${x.team_pref}」に変える`) : null]
            : chk(x, 'create', `「${x.new_name}」としてマスタに追加${x.team_has_logo ? '（ロゴも）' : ''}`)));
    const sec = (title, note, list) => list.length ? h('section', { class: 'msync-sec' }, h('h3', null, `${title}（${list.length}）`), note ? h('p', { class: 'muted small', style: { margin: '0 0 6px' } }, note) : null, list.map(rowEl)) : null;
    modal({ title: 'マスタへ反映', content: h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, 'この大会のチームのロゴ・都道府県を、チームマスタに反映します。チェックしたものだけが変わります。大会のチームのデータは変わりません。'),
      !r.rows.length ? h('p', { class: 'empty' }, 'マスタと違うところはありません。') : null,
      sec('マスタが空のもの', 'マスタにまだ無いロゴ・都道府県を、大会のもので埋めます（最初からチェックしています）。', fills),
      sec('大会とマスタで違うもの', 'どちらが正しいか確かめて、大会のほうが正しいものだけチェックしてください。チェックしなければマスタのままです。', differs),
      sec('マスタに無いチーム', '新しくマスタに追加するものをチェックしてください。', news)),
      actions: r.rows.length ? [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: 'チェックしたものを反映', kind: 'btn-primary', onClick: async () => {
        const items = [...pick].filter(([, v]) => v.logo || v.pref || v.create).map(([team_id, v]) => ({ team_id, ...v }));
        if (!items.length) { toast('反映するものをチェックしてください', true); return true; }
        const res = await run(() => api('POST', `/api/admin/tournaments/${id}/master-sync`, { items }));
        if (!res) return true;
        masterCache = null; swapMasters = undefined;
        toast([res.updated ? `${res.updated}チームのマスタを更新` : '', res.created ? `${res.created}チームをマスタに追加` : '', res.skipped ? `${res.skipped}件は変更できませんでした` : ''].filter(Boolean).join('・') || '変わったところはありませんでした');
        return false;
      } }] : [{ label: '閉じる', kind: 'btn-primary' }] });
  }

  // ===== 当日のチームの入れ替え：来られないチームの枠に、別のチームを入れる（日程・組み合わせ・結果はそのまま） =====
  // 前の名前・ロゴなどはサーバーに記録され、［元に戻す］で戻せる
  var swapMasters; // 入れ替えの候補（チームマスタ）。大会の画面を開いている間は使い回す
  function openSwap(cat) {
    // どの枠（チーム）を入れ替えるかを選ぶ
    const dlg = modal({ title: 'チームを入れ替える', content: h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, '来られなくなったチームを選んでください。その枠に別のチームを入れます。'),
      h('div', { class: 'swap-pick' }, cat.teams.map((tm) => h('button', { class: 'pick', type: 'button', onclick: () => { dlg.close(); swapTeam(cat, tm); } },
        tm.logo ? h('img', { src: tm.logo, alt: '', width: 28, height: 28, style: { objectFit: 'contain', borderRadius: '50%' } }) : null,
        tm.name, tm.group_label ? h('span', { class: 'g' }, `${tm.group_label}組`) : null)))) });
  }
  function swapTeam(cat, tm) {
    const done = cat.matches.filter((m) => m.status === 'confirmed' && (m.home_team_id === tm.id || m.away_team_id === tm.id)).length;
    const f = { q: '', suf: '', name: '' };
    const list = h('div', { class: 'ms-list' });
    const used = new Set(cat.teams.filter((x) => x.id !== tm.id).map((x) => (x.base_name ?? x.name).normalize('NFKC').replace(/\s/g, '')));
    let dlg = null;
    const go = async (body, label) => {
      if (!(await confirmDialog('チームを入れ替えます', `「${tm.name}」→「${label}」　日程・組み合わせ・コートはそのままで、この枠の試合が「${label}」の試合になります。${done ? `確定した結果（${done}試合）も、そのまま「${label}」のものになります。` : ''}あとから［元に戻す］で戻せます。`, '入れ替える'))) return;
      if (await run(() => api('POST', `/api/admin/teams/${tm.id}/swap`, body), `「${label}」に入れ替えました`)) { if (dlg) dlg.close(); await reload(); }
    };
    const input = h('input', { type: 'search', placeholder: 'チーム名の一部で探す', 'aria-label': 'チームマスタを探す', autocomplete: 'off', oninput: (e) => { f.q = e.target.value; draw(); } });
    const sufSel = h('select', { 'aria-label': '同じクラブの何チーム目か', onchange: (e) => { f.suf = e.target.value; draw(); } },
      ['', 'A', 'B', 'C', 'D', '①', '②', '③'].map((v) => h('option', { value: v }, v ? `${v}を付ける` : '印なし')));
    function draw() {
      const q = f.q.trim();
      if (!swapMasters) { mount(list, h('p', { class: 'muted small' }, '読み込んでいます…')); return; }
      if (!q) { mount(list, h('p', { class: 'muted small', style: { margin: 0 } }, `チームマスタ（${swapMasters.length}チーム）から探せます。`)); return; }
      const k = normKey(q), lk = looseKey(q);
      const hits = swapMasters.filter((m) => { const n = normKey(m.name); return n.includes(k) || (lk.length >= 2 && looseKey(m.name).includes(lk)) || (m.short_name && normKey(m.short_name).includes(k)) || (m.prefecture && m.prefecture.startsWith(q)); }).slice(0, 30);
      mount(list, hits.map((m) => {
        const nm = teamName(m, f.suf);
        const dup = used.has(nm.normalize('NFKC').replace(/\s/g, ''));
        return h('div', { class: 'ms-row' },
          h('div', { class: 'ms-main' }, h('strong', null, nm), h('small', { class: 'muted' }, m.prefecture || '都道府県なし')),
          dup ? h('span', { class: 'tag' }, 'このカテゴリに出場中') : h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => go({ master_id: m.id, name: nm }, nm) }, 'このチームにする'));
      }), !hits.length ? h('p', { class: 'muted small', style: { margin: '0 0 6px' } }, '見つかりませんでした。下の欄に名前を入れて入れ替えることもできます。') : null);
    }
    const nameIn = h('input', { type: 'text', placeholder: '例：みどり台SSS', oninput: (e) => { f.name = e.target.value; } });
    dlg = modal({ title: 'チームを入れ替える', content: h('div', { class: 'stack' },
      h('p', { style: { margin: 0 } }, h('b', null, tm.name), ' の枠に入れるチームを選んでください。', h('br'),
        h('span', { class: 'muted small' }, `日程・組み合わせ・コートはそのままです。${done ? `確定した結果（${done}試合）も新しいチームのものになります。` : ''}あとから［元に戻す］で戻せます。`)),
      h('div', { class: 'ms-bar' }, input, sufSel),
      list,
      h('details', null, h('summary', { class: 'small' }, 'マスタに無いチームを名前で入れる'),
        h('div', { class: 'row', style: { marginTop: '8px', gap: '8px' } }, nameIn,
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { const v = f.name.trim(); if (!v) return toast('チーム名を入れてください', true); go({ name: v }, v); } }, 'この名前にする')))) });
    if (!swapMasters) run(() => api('GET', `/api/admin/tournaments/${id}/swap-masters`)).then((r) => { swapMasters = r ? r.masters : []; draw(); });
    draw();
    setTimeout(() => input.focus(), 50);
  }

  function editTeam(tm) {
    const f = { name: tm.base_name ?? tm.name, short_name: tm.short_name || '', club: tm.club || '', logo: tm.logo, prefecture: tm.prefecture || '' };
    const img = h('div');
    const drawImg = () => mount(img, f.logo ? h('div', { class: 'row' }, h('img', { src: f.logo, alt: '', width: 48, height: 48, style: { objectFit: 'contain' } }),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.logo = null; drawImg(); } }, 'ロゴを外す')) : null);
    drawImg();
    modal({
      title: 'チームを編集',
      content: h('div', { class: 'stack' },
        h('label', { class: 'field' }, h('span', null, 'チーム名'), h('input', { type: 'text', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, '略称（関係者の更新表示などに使用）'), h('input', { type: 'text', value: f.short_name, oninput: (e) => { f.short_name = e.target.value; } })),
        h('div', { class: 'grid-form' },
          h('label', { class: 'field' }, h('span', null, 'クラブ名'), h('input', { type: 'text', value: f.club, oninput: (e) => { f.club = e.target.value; } })),
          h('label', { class: 'field tm-pref' }, h('span', null, '都道府県'), prefPicker(f.prefecture, (v) => { f.prefecture = v; }))),
        h('div', null, h('span', { class: 'small', style: { fontWeight: 700 } }, 'ロゴ'), img,
          h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', 'aria-label': 'チームロゴの画像', onchange: async (e) => {
            const v = await chooseTeamLogo(e);
            if (v) { f.logo = v; drawImg(); }
          } }))),
      actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
        if (await run(() => api('PATCH', `/api/admin/teams/${tm.id}`, f), '保存しました')) await reload();
      } }],
    });
  }

  // ===== 貼り付けた参加チーム一覧をマスタと照らし合わせて、確認してからまとめて登録する =====
  async function openTeamReview(cat, rows) {
    const res = await run(() => api('GET', '/api/admin/team-master'));
    if (!res) return false;
    const index = buildIndex(res.masters);
    const byId = Object.fromEntries(res.masters.map((m) => [m.id, m]));
    const have = new Set(cat.teams.map((x) => (x.base_name ?? x.name).normalize('NFKC').replace(/\s/g, '')));
    const items = rows.map((r) => {
      const x = matchRow(r, index);
      const sp = splitSuffix(r.name);
      const strong = sp && sp.strong ? sp : null;
      const it = { ...x, choice: x.status === 'match' ? x.master.id : x.status === 'new' ? 'new' : '', suf: x.suffix || '',
        mname: strong ? strong.base : r.name, msuf: strong ? strong.suffix : '', mpref: r.pref || '', mshort: r.shortName || '', toMaster: true, logo: null };
      if (x.status === 'similar' && x.candidates.length === 1 && x.suffix === '' && x.candidates[0].name === r.name) it.choice = x.candidates[0].id;
      const finalName = it.choice && it.choice !== 'new' && it.choice !== 'skip' ? teamName(byId[it.choice], it.suf) : teamName({ name: it.mname }, it.msuf);
      if (have.has(finalName.normalize('NFKC').replace(/\s/g, ''))) { it.dup = true; it.choice = 'skip'; }
      return it;
    });
    // 同じ貼り付けの中に「○○A」「○○ B」のような兄弟チームがあれば、同じクラブ（○○）のA・Bとして分ける
    const baseKey = (n) => (n || '').normalize('NFKC').toLowerCase().replace(/[\s.\-_・]/g, '');
    const fresh = items.filter((it) => it.status === 'new').map((it) => ({ it, sp: splitSuffix(it.name) })).filter((x) => x.sp);
    const cnt = {};
    for (const x of fresh) cnt[baseKey(x.sp.base)] = (cnt[baseKey(x.sp.base)] || 0) + 1;
    for (const x of fresh) if (cnt[baseKey(x.sp.base)] > 1) { x.it.mname = x.sp.base; x.it.msuf = x.sp.suffix; }
    const list = h('div', { class: 'tm-review' });
    const summary = h('p', { class: 'small', style: { margin: '0 0 8px' } });
    const label = { match: ['一致', 'ok'], similar: ['確認', 'warn'], new: ['新規', 'new'] };
    const drawSummary = () => {
      const n = (k) => items.filter((it) => it.status === k).length;
      const left = items.filter((it) => it.choice === '').length;
      mount(summary, `一致 ${n('match')}件・確認 ${n('similar')}件・新規 ${n('new')}件`, left ? h('strong', { style: { color: 'var(--live)', marginLeft: '8px' } }, `選んでいない行が${left}件あります`) : null);
    };
    const drawRow = (it, box) => {
      const lg = h('span', null, it.logo ? h('img', { class: 'tm-logo', src: it.logo, alt: '選んだロゴ' }) : null);
      const m = it.choice && byId[it.choice];
      const opts = it.status === 'match' ? [it.master] : it.candidates;
      const preview = m ? teamName(m, it.suf) + prefText(m.prefecture || it.pref) : it.choice === 'new' ? teamName({ name: it.mname || '' }, it.msuf) + prefText(it.mpref) : '';
      mount(box,
        h('div', { class: 'tm-rv-head' },
          h('span', { class: `tm-badge ${label[it.status][1]}` }, label[it.status][0]),
          h('span', { class: 'tm-input', title: '貼り付けた文字' }, it.input),
          it.dup ? h('span', { class: 'tag' }, 'すでに登録済み') : null),
        h('div', { class: 'tm-rv-body' },
          m ? masterLogo(m, 32) : h('span', { class: 'tm-logo tm-nologo' }),
          h('select', { 'aria-label': '登録するチーム', onchange: (e) => { it.choice = e.target.value; drawRow(it, box); drawSummary(); } },
            it.choice === '' ? h('option', { value: '', selected: true }, '— どれか選んでください —') : null,
            opts.map((c) => h('option', { value: c.id, selected: it.choice === c.id }, `${c.name}${prefText(c.prefecture)}${c.owner ? `　登録：${c.owner}` : ''}`)),
            h('option', { value: 'new', selected: it.choice === 'new' }, '＋ 新しいチームとして登録'),
            h('option', { value: 'skip', selected: it.choice === 'skip' }, '登録しない')),
          m ? h('label', { class: 'tm-suf' }, h('span', null, 'A・Bなど'), h('input', { type: 'text', value: it.suf, maxlength: 4, oninput: (e) => { it.suf = e.target.value.trim(); pv.textContent = `大会での名前：${teamName(m, it.suf)}${prefText(m.prefecture || it.pref)}`; } })) : null),
        it.choice === 'new' ? h('div', { class: 'tm-rv-new' },
          h('label', { class: 'field' }, h('span', null, 'チーム名（クラブ名）'), h('input', { type: 'text', value: it.mname, oninput: (e) => { it.mname = e.target.value; pv.textContent = `大会での名前：${teamName({ name: it.mname }, it.msuf)}${prefText(it.mpref)}`; } })),
          h('label', { class: 'field tm-suf' }, h('span', null, 'A・Bなど'), h('input', { type: 'text', value: it.msuf, maxlength: 4, oninput: (e) => { it.msuf = e.target.value.trim(); pv.textContent = `大会での名前：${teamName({ name: it.mname }, it.msuf)}${prefText(it.mpref)}`; } })),
          h('label', { class: 'field tm-pref' }, h('span', null, '都道府県'), prefPicker(it.mpref, (v) => { it.mpref = v; pv.textContent = `大会での名前：${teamName({ name: it.mname }, it.msuf)}${prefText(it.mpref)}`; })),
          h('label', { class: 'field tm-short' }, h('span', null, '略称（任意）'), h('input', { type: 'text', value: it.mshort, oninput: (e) => { it.mshort = e.target.value; } })),
          h('label', { class: 'field tm-logo-field' }, h('span', null, 'ロゴ（任意）'), h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', onchange: async (e) => { const v = await chooseTeamLogo(e); if (v) { it.logo = v; mount(lg, h('img', { class: 'tm-logo', src: v, alt: '選んだロゴ' })); } } }), lg),
          h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: it.toMaster, onchange: (e) => { it.toMaster = e.target.checked; } }), 'チームマスタにも登録する（次回から自動で入ります）')) : null,
        h('div', { class: 'tm-preview muted small' }));
      const pv = box.querySelector('.tm-preview');
      pv.textContent = preview ? `大会での名前：${preview}` : '';
    };
    items.forEach((it) => { const box = h('div', { class: `tm-rv ${it.status}` }); drawRow(it, box); list.append(box); });
    drawSummary();
    return new Promise((resolve) => {
      let done = false;
      modal({
        title: `参加チームの確認（${items.length}行）`,
        content: h('div', null,
          h('p', { class: 'muted small', style: { marginTop: 0 } }, '「一致」はマスタの名前・都道府県・ロゴで登録します。「確認」は似ているチームから選んでください。マスタに無いチームは「新規」で、チームマスタにも追加されます。'),
          summary, list),
        onClose: () => { if (!done) resolve(false); },
        actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: 'まとめて登録', kind: 'btn-primary', onClick: async () => {
          const left = items.filter((it) => it.choice === '').length;
          if (left) { toast(`「確認」の行で、登録するチームを選んでください（残り${left}件）`, true); return true; }
          const picked = items.filter((it) => it.choice && it.choice !== 'skip');
          const finalOf = (it) => (byId[it.choice] ? teamName(byId[it.choice], it.suf) : teamName({ name: (it.mname || '').trim() }, it.msuf));
          const seen = new Set(), twice = [];
          for (const it of picked) { const k = baseKey(finalOf(it)); if (seen.has(k)) twice.push(finalOf(it)); seen.add(k); }
          if (twice.length) { toast(`同じチームが2回入っています：${[...new Set(twice)].join('、')}（片方を「登録しない」にしてください）`, true); return true; }
          const teams = picked.map((it) => {
            const m = byId[it.choice];
            if (m) return { name: teamName(m, it.suf), short_name: m.short_name ? teamName({ name: m.short_name }, it.suf) : null, club: m.name, prefecture: m.prefecture || it.pref || null, master_id: m.id };
            const base = (it.mname || '').trim();
            return { name: teamName({ name: base }, it.msuf), short_name: it.mshort ? teamName({ name: it.mshort.trim() }, it.msuf) : null, club: it.msuf ? base : it.club || null,
              prefecture: it.mpref || null, newMaster: it.toMaster, master_name: base, master_short_name: it.mshort || null, logo: it.logo || null };
          }).filter((x) => x.name);
          if (!teams.length) { toast('登録するチームがありません', true); return true; }
          const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/teams`, { teams }));
          if (!r) return true;
          toast(`${r.added}チームを登録しました${r.masterCreated ? `（チームマスタに${r.masterCreated}チームを追加）` : ''}`);
          done = true; resolve(true);
          await reload();
        } }],
      });
    });
  }

  // ----- 組み分け・日程 -----

  function scheduleTab(t, cat, editable) {
    const box = h('div');
    if (!editable) {
      box.append(h('p', { class: 'notice' }, ro() ? (isViewer() ? '閲覧専用のアカウントのため、組み分けと日程は確認だけできます。' : '共有された大会のため、組み分けと日程は確認だけできます。')
        : t.status === 'live'
        ? '開催中は組み合わせを変更できません。遅れが出たら、遅らせたい試合をタップすると、そのコートの以降の試合をまとめてずらせます。'
        : t.status === 'published' ? '公開中のため、組み分けと日程はロックされています。変更する場合は、上の「ロックを一時解除」を押してください。'
          : '終了した大会は変更できません。'));
    } else {
      if (cat.config.format !== 'knockout') box.append(constraintsPanel(cat));
      box.append(groupingPanel(cat));
    }
    if (cat.matches.length) {
      const names = teamMap(cat);
      box.append(h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '現在の日程'), h('span', { class: 'spacer' }),
          ro() ? null : h('button', { class: 'btn btn-sm btn-primary no-print', type: 'button', onclick: () => openRetime(cat) }, '時間の調整（雨天・遅れ）'),
          h('button', { class: 'btn btn-sm no-print', type: 'button', onclick: () => openPrintDialog(data.tournament, data.categories, cat.id) }, 'PDFで出力'),
          ro() ? null : h('button', { class: 'btn btn-sm no-print', type: 'button', onclick: () => undoLast(cat) }, '↶ 1つ前に戻す'),
          editable ? h('button', { class: 'btn btn-sm btn-danger no-print', type: 'button', onclick: () => deleteSchedule(cat) }, '日程を削除') : null),
        editable ? h('p', { class: 'muted small no-print', style: { marginTop: 0 } }, '試合をタップして選ぶと、移動先の枠をタップして入れ替えたり、［⇄ 左右を入れ替える］で左右を反対にしたりできます。入れ替えて「第◯節」の番号が時刻の順でなくなったときは、そろえるかどうかの確認が出ます。間違えたときは［↶ 1つ前に戻す］を押してください。') : null,
        !ro() && roundsOutOfOrder(cat).length ? h('div', { class: 'notice row no-print', style: { marginBottom: '8px', alignItems: 'center' } },
          h('span', { style: { flex: 1 } }, `${roundsOutOfOrder(cat).map((g) => `${g}組`).join('・')}の「第◯節」の番号が、時刻の順になっていません。`),
          h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => renumberRounds(cat) }, '節の番号をそろえる')) : null,
        warningsList(cat.warnings),
        selectedBar(cat),
        h('div', { class: 'table-wrap' }, scheduleGrid(cat, cat.matches, {
          editable: editable || t.status === 'live' || isOp(),
          live: false,
          onPick: async (m, slot, court) => {
            const dayOf2 = t.status === 'live' || isOp();
            if (!editable && !dayOf2) return;
            if (dayOf2 && !st.moveSel && m && m.status !== 'none') { toast('結果が入った試合は動かせません', true); return; }
            if (!st.moveSel) { if (m) { st.moveSel = m.id; render(); } return; }
            if (m && m.id === st.moveSel) { st.moveSel = null; render(); return; }
            const matchId = st.moveSel;
            st.moveSel = null;
            // 誤タップで気づかずに動かさないよう、何と何を入れ替えるかを見せて確認する
            if (!(await confirmMove(cat, cat.matches.find((x) => x.id === matchId), m, slot, court))) { render(); return; }
            if (await run(() => api('POST', `/api/admin/categories/${cat.id}/move`, { matchId, slot, court }), '入れ替えました（間違えたときは［↶ 1つ前に戻す］）')) { await reload(); await askRenumber(cat.id); }
            else render();
          },
          names,
        }))));
    }
    // エキシビジョン・余興と、空いたコートのトレーニングマッチ（日程があるとき）
    if (cat.matches.length || (cat.events || []).length) box.append(eventsPanel(t, cat, reload, { canEdit: !ro() }));
    return box;
  }

  const evSideName = (cat, v) => evSide(cat, v).text;

  // 日程の入れ替えの確認：選んだ試合と、移動先（試合 または 空いた枠）を並べて見せる
  async function confirmMove(cat, a, b, slot, court) {
    if (!a) return false;
    const cache = { teams: teamMap(cat), codes: codeMap(cat) };
    const vs = (m) => `${sideInfo(m, 'home', cat, cache).text} - ${sideInfo(m, 'away', cat, cache).text}`;
    const at = (m) => `${toHHMM(m.start_min)} ${courtName(cat.config, m.court)}`;
    const slotTime = (() => { const xs = cat.matches.filter((x) => x.slot === slot); return xs.length ? toHHMM(Math.min(...xs.map((x) => x.start_min))) : `第${slot + 1}枠`; })();
    const body = b
      ? `【${a.label}】${vs(a)}\n　${at(a)} → ${at(b)}\n\n【${b.label}】${vs(b)}\n　${at(b)} → ${at(a)}\n\n2つの試合の時刻・コートが入れ替わります。`
      : `【${a.label}】${vs(a)}\n　${at(a)} → ${slotTime} ${courtName(cat.config, court)}（空いている枠）\n\nこの試合の時刻・コートが変わります。`;
    return confirmDialog(b ? 'この2試合を入れ替えますか？' : 'この試合を移動しますか？', `${body}\n間違えたときは［↶ 1つ前に戻す］で戻せます。`, b ? '入れ替える' : '移動する');
  }

  // 日程で試合を選んでいるとき：左右の入れ替え・選択の解除
  function selectedBar(cat) {
    const m = st.moveSel && cat.matches.find((x) => x.id === st.moveSel);
    if (!m) return null;
    const cache = { teams: teamMap(cat), codes: codeMap(cat) };
    const hn = sideInfo(m, 'home', cat, cache).text, an = sideInfo(m, 'away', cat, cache).text;
    return h('div', { class: 'sel-bar no-print' },
      h('div', { class: 'sel-bar-t' }, h('small', null, `選択中：${m.label}`), h('strong', null, `${hn}  -  ${an}`)),
      h('span', { class: 'muted small' }, data.tournament.status === 'live' || isOp() ? 'まだ行っていない試合をタップすると、時刻・コートが入れ替わります' : '移動先の枠をタップすると入れ替わります'),
      data.tournament.status === 'live' && m.status === 'none' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { st.moveSel = null; render(); openDelay(cat, m); } }, 'このコートの時間をずらす') : null,
      data.tournament.status === 'live' && m.status === 'none' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { st.moveSel = null; render(); openToEnd(cat, m); } }, 'コートの最後に回す') : null,
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: async () => {
        const id2 = m.id;
        if (!(await confirmDialog('左右を入れ替えますか？', `${m.label}　${hn} - ${an}\n↓\n${m.label}　${an} - ${hn}\n\n左側（審判の担当など）が反対になります。結果が入っている場合は得点も一緒に入れ替えます。`, '入れ替える'))) return;
        st.moveSel = null;
        if (await run(() => api('POST', `/api/admin/matches/${id2}/flip`), '左右を入れ替えました（間違えたときは［↶ 1つ前に戻す］）')) await reload(); else render();
      } }, '⇄ 左右を入れ替える'),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { st.moveSel = null; render(); } }, '選択を解除'));
  }

  // 1つ前に戻す：入れ替え・節の番号のそろえ・時間の調整を、直前の状態に戻す（結果はそのまま）
  async function undoLast(cat) {
    const r = await run(() => api('GET', `/api/admin/categories/${cat.id}/retime/history`));
    const last = r && r.history && r.history[0];
    if (!last) { toast('戻せる操作がありません', true); return; }
    if (!(await confirmDialog('1つ前に戻します', `「${last.label}」の前の状態に戻します。試合の結果はそのまま残ります。`, '戻す'))) return;
    if (await run(() => api('POST', `/api/admin/categories/${cat.id}/retime/undo`), '1つ前に戻しました')) await reload();
  }
  // 予選リーグの「第◯節」が、組ごとに時刻の順になっていない組を返す（1節の試合数＝組のチーム数÷2）
  function roundsOutOfOrder(cat) {
    const size = {}; for (const x of cat.teams) if (x.group_label) size[x.group_label] = (size[x.group_label] || 0) + 1;
    const bad = [];
    for (const g of [...new Set(cat.matches.filter((m) => m.stage === 'league').map((m) => m.group_label))].sort()) {
      const per = Math.max(1, Math.floor((size[g] || 2) / 2));
      const list = cat.matches.filter((m) => m.stage === 'league' && m.group_label === g).sort((a, b) => a.slot - b.slot || a.court - b.court);
      if (list.some((m, i) => m.round !== Math.floor(i / per) + 1)) bad.push(g);
    }
    return bad;
  }
  // 入れ替えの後に、節の番号が時刻の順になっていなければ確認する
  async function askRenumber(catId) {
    const cat = (data.categories || []).find((c) => c.id === catId);
    const bad = cat ? roundsOutOfOrder(cat) : [];
    if (!bad.length) return;
    if (!(await confirmDialog('節の番号をそろえますか？', `入れ替えで、${bad.map((g) => `${g}組`).join('・')}の「第◯節」の番号が時刻の順になっていません。時刻の順に振り直しますか？（日程の時刻やコートは変わりません。［↶ 1つ前に戻す］で元に戻せます）`, 'そろえる'))) return;
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/renumber`));
    if (r) { toast(r.changed ? `${r.changed}試合の節の番号をそろえました` : 'すでに時刻の順になっています'); if (r.changed) await reload(); }
  }
  async function renumberRounds(cat) {
    if (!(await confirmDialog('節の番号をそろえます', '予選リーグの「第◯節」の番号を、組ごとに時刻の順で振り直します（日程の時刻やコートは変わりません）。［↶ 1つ前に戻す］で元に戻せます。', 'そろえる'))) return;
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/renumber`));
    if (!r) return;
    toast(r.changed ? `${r.changed}試合の節の番号をそろえました` : 'すでに時刻の順になっています');
    if (r.changed) await reload();
  }

  function constraintsPanel(cat) {
    const g = cat.config.grouping || { fixed: {}, separate: [] };
    const labels = Array.from({ length: cat.config.groups }, (_, i) => String.fromCharCode(65 + i));
    const tm = teamMap(cat);
    const save = async (grouping) => {
      if (await run(() => api('PATCH', `/api/admin/categories/${cat.id}`, { config: { grouping } }), '保存しました')) await reload();
    };
    const fixTeam = h('select', null, h('option', { value: '' }, 'チームを選ぶ'), cat.teams.map((x) => h('option', { value: x.id }, x.name)));
    const fixGroup = h('select', null, labels.map((l) => h('option', { value: l }, `${l}組`)));
    const sepA = h('select', null, h('option', { value: '' }, 'チームを選ぶ'), cat.teams.map((x) => h('option', { value: x.id }, x.name)));
    const sepB = h('select', null, h('option', { value: '' }, 'チームを選ぶ'), cat.teams.map((x) => h('option', { value: x.id }, x.name)));
    return h('details', { class: 'panel', open: Object.keys(g.fixed || {}).length || (g.separate || []).length ? true : null },
      h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '組み分けの条件（主催チームの固定・同組NG）'),
      h('div', { class: 'stack', style: { marginTop: '12px' } },
        h('p', { class: 'muted small', style: { margin: 0 } }, '同じクラブのチーム（A・Bチームなど）は、できるだけ別の組になります。都道府県が分かるときは、同じ都道府県のチームが1つの組に偏らないように分けます。'),
        h('h3', null, '組を固定するチーム'),
        Object.entries(g.fixed || {}).map(([tid, gl]) => h('div', { class: 'row' }, h('span', null, `${tm[tid]?.name || '（削除済み）'} → ${gl}組`), h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { const fixed = { ...g.fixed }; delete fixed[tid]; save({ ...g, fixed }); } }, '外す'))),
        h('div', { class: 'row' }, h('div', { style: { flex: '2 1 160px' } }, fixTeam), h('div', { style: { flex: '1 1 80px' } }, fixGroup),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { if (fixTeam.value) save({ ...g, fixed: { ...g.fixed, [fixTeam.value]: fixGroup.value } }); } }, '追加')),
        h('h3', null, '同じ組にしない組み合わせ'),
        (g.separate || []).map(([a, b], i) => h('div', { class: 'row' }, h('span', null, `${tm[a]?.name || '-'} と ${tm[b]?.name || '-'}`), h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => save({ ...g, separate: g.separate.filter((_, j) => j !== i) }) }, '外す'))),
        h('div', { class: 'row' }, h('div', { style: { flex: '1 1 140px' } }, sepA), h('div', { style: { flex: '1 1 140px' } }, sepB),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { if (sepA.value && sepB.value && sepA.value !== sepB.value) save({ ...g, separate: [...(g.separate || []), [sepA.value, sepB.value]] }); } }, '追加'))));
  }

  function groupingPanel(cat) {
    const ko = cat.config.format === 'knockout';
    const tm = teamMap(cat);
    const labels = Array.from({ length: cat.config.groups }, (_, i) => String.fromCharCode(65 + i));
    let d = st.drafts[cat.id];
    if (!d) {
      if (ko) {
        const order = cat.teams.map((x) => x.id);
        d = { order, warnings: [] };
      } else if (cat.teams.some((x) => x.group_label)) {
        d = { assignment: Object.fromEntries(cat.teams.map((x) => [x.id, x.group_label || labels[0]])), warnings: [] };
      }
    }
    const preview = st.preview[cat.id];
    const panel = h('section', { class: 'panel' });

    const randomize = async () => {
      const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/grouping`));
      if (!r) return;
      st.drafts[cat.id] = ko ? { order: r.order, warnings: [] } : { assignment: r.assignment, warnings: r.warnings };
      delete st.preview[cat.id];
      render();
    };
    const makePreview = async () => {
      const body = ko ? { order: d.order, dryRun: true } : { assignment: d.assignment, dryRun: true };
      const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/generate`, body));
      if (r) { st.drafts[cat.id] = d; st.preview[cat.id] = r; render(); }
    };
    const apply = async () => {
      if (cat.matches.some((m) => m.status !== 'none') && !(await confirmDialog('日程を作り直します', '登録済みの結果はすべて消えます。', '作り直す', true))) return;
      const body = ko ? { order: d.order } : { assignment: d.assignment };
      const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/generate`, body), '日程を反映しました');
      if (r) { delete st.preview[cat.id]; delete st.drafts[cat.id]; await reload(); }
    };

    const groupsView = () => {
      if (ko) {
        return h('div', null,
          h('p', { class: 'muted small' }, '上から順にトーナメントの枠に入ります（1番と最後が逆の山）。チーム数が2・4・8・16でない場合は上位に不戦（シード）が入ります。'),
          d.order.map((tid, i) => h('div', { class: 'row', style: { padding: '4px 0', borderBottom: '1px solid var(--line)' } },
            h('span', { class: 'num', style: { width: '28px', fontWeight: 700 } }, i + 1), h('span', null, tm[tid]?.name), h('span', { class: 'spacer' }),
            h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '上へ', disabled: i === 0, onclick: () => { [d.order[i - 1], d.order[i]] = [d.order[i], d.order[i - 1]]; st.drafts[cat.id] = d; delete st.preview[cat.id]; render(); } }, '↑'),
            h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '下へ', disabled: i === d.order.length - 1, onclick: () => { [d.order[i + 1], d.order[i]] = [d.order[i], d.order[i + 1]]; st.drafts[cat.id] = d; delete st.preview[cat.id]; render(); } }, '↓'))));
      }
      const by = Object.fromEntries(labels.map((l) => [l, []]));
      for (const x of cat.teams) (by[d.assignment[x.id]] ||= []).push(x);
      return h('div', { class: 'grid-form', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' } },
        Object.keys(by).sort().map((l) => h('div', { class: 'panel', style: { padding: '10px' } },
          h('h3', { style: { marginBottom: '6px' } }, `${l}組（${by[l].length}）`),
          by[l].map((x) => h('div', { class: 'row', style: { padding: '2px 0' } }, h('span', { style: { flex: 1 } }, x.name),
            h('select', { style: { width: '76px', minHeight: '34px', padding: '2px' }, 'aria-label': `${x.name}の組`, onchange: (e) => { d.assignment[x.id] = e.target.value; st.drafts[cat.id] = d; delete st.preview[cat.id]; render(); } },
              labels.map((o) => h('option', { value: o, selected: o === l }, `${o}組`))))))));
    };

    mount(panel,
      h('div', { class: 'panel-head' }, h('h2', null, ko ? 'トーナメントの組み合わせ' : '組み分け'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: randomize, disabled: cat.teams.length < 2 }, ko ? 'ランダムに抽選' : 'ランダムに組み分け')),
      cat.teams.length < 2 ? h('p', { class: 'empty' }, '先に「チーム」でチームを登録してください') : null,
      d ? warningsList((d.warnings || []).map((text) => ({ level: 'warn', text }))) : null,
      d ? groupsView() : cat.teams.length >= 2 ? h('p', { class: 'muted' }, '「ランダムに組み分け」を押すと、条件を守って組を決めます。決まった後で手動でも変更できます。') : null,
      d && cat.config.format === 'league_knockout' ? h('p', { class: 'notice', style: { marginTop: '12px' } }, '決勝の形式（保存済みの設定）：',
        planBrackets(cat).filter((b) => b.n >= 2).map((b, i) => [i ? '・' : '', h('strong', null, b.name), b.format === 'league' ? '（総当たり）' : '']),
        h('span', { class: 'muted small', style: { display: 'block', marginTop: '2px' } }, '変える場合は「設定」で変更し、「設定を保存」を押してから日程を作成してください。')) : null,
      d ? h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn btn-primary', type: 'button', onclick: makePreview }, '日程を作成して確認')) : null,
      preview ? h('div', { style: { marginTop: '16px' } },
        h('h3', { style: { marginBottom: '6px' } }, '日程の確認（まだ反映されていません）'),
        warningsList(preview.warnings),
        h('div', { class: 'table-wrap' }, scheduleGrid(cat, preview.matches, { names: tm, editable: false, breaks: preview.dayBreakSlots })),
        h('div', { class: 'row', style: { marginTop: '12px' } },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: apply }, 'この内容で反映'),
          h('button', { class: 'btn', type: 'button', onclick: () => { delete st.preview[cat.id]; render(); } }, 'やり直す'))) : null);
    return panel;
  }

  function scheduleGrid(cat, matches, opts) {
    const cfg = opts.breaks ? { ...cat.config, dayBreakSlots: opts.breaks } : cat.config;
    const multi = dayTotal(cfg) > 1;
    let prevDay = -1;
    const cache = { teams: opts.names || teamMap(cat), codes: Object.fromEntries(matches.filter((m) => m.code).map((m) => [m.code, m])) };
    const fakeCat = { ...cat, matches };
    const slots = [...new Set(matches.map((m) => m.slot))].sort((a, b) => a - b);
    if (opts.editable && st.moveSel) slots.push((slots[slots.length - 1] ?? -1) + 1);
    const warnIds = new Set((cat.warnings || []).flatMap((w) => w.ids || []));
    const rows = [];
    // 試合以外の枠（エキシビジョン・余興、空いたコートのTM）：始まる時刻の位置に1行で
    const shownEv = new Set();
    const evRow = (ev) => h('tr', { class: `ev-row ${ev.kind === 'tm' ? 'ev-tm' : 'ev-ex'}` }, h('td', { class: 't' }, toHHMM(ev.start)),
      h('td', { colspan: cfg.courts }, h('span', { class: `flag ${ev.kind === 'tm' ? 'flag-tm' : 'flag-ex'}` }, ev.kind === 'tm' ? 'TM' : 'エキシビジョン'), ' ',
        h('b', null, ev.kind === 'tm' ? `${evSideName(cat, ev.home)} vs ${evSideName(cat, ev.away)}` : ev.title), `　${evTime(ev)}　${evCourts(cfg, ev)}`,
        ro() ? null : h('button', { class: 'btn btn-sm btn-ghost no-print', type: 'button', style: { marginLeft: '8px' }, onclick: () => openEventEditor(data.tournament, cat, ev, ev.kind, reload) }, '直す')));
    let prevSession = null;
    for (const s of slots) {
      const inSlot = matches.filter((m) => m.slot === s);
      const d = dayOf(cfg, s);
      if (d !== prevDay && prevDay >= 0 && !opts.breaks) for (const ev of (cat.events || []).filter((x) => x.day === prevDay && !shownEv.has(x.id))) { shownEv.add(ev.id); rows.push(evRow(ev)); }
      if (multi && d !== prevDay) {
        rows.push(h('tr', { class: 'day-row' }, h('td', { colspan: cfg.courts + 1 }, dayLabel({ ...cat, config: cfg }, d, data.tournament))));
        prevSession = null;
      }
      prevDay = d;
      const session = inSlot[0]?.session || prevSession;
      if (prevSession === 'am' && session === 'pm') rows.push(h('tr', { class: 'lunch' }, h('td', { colspan: cfg.courts + 1 }, '昼休憩')));
      prevSession = session;
      const rowTime = inSlot.length ? Math.min(...inSlot.map((m) => m.start_min)) : null;
      if (rowTime != null && !opts.breaks) {
        for (const ev of (cat.events || []).filter((x) => x.day === d && x.start <= rowTime && !shownEv.has(x.id))) {
          shownEv.add(ev.id);
          rows.push(evRow(ev));
        }
      }
      rows.push(h('tr', null,
        h('td', { class: 't' }, rowTime != null ? toHHMM(rowTime) : '追加'),
        Array.from({ length: cfg.courts }, (_, c) => {
          const m = inSlot.find((x) => x.court === c);
          if (!m) {
            const ev = rowTime != null ? (cat.events || []).find((x) => x.day === d && evCovers(x, c) && x.start <= rowTime && x.start + x.len > rowTime) : null;
            if (ev && !st.moveSel) return h('td', null, h('div', { class: `cell ev-cell ${ev.kind === 'tm' ? 'ev-tm' : 'ev-ex'}` }, h('span', { class: 'cl' }, ev.kind === 'tm' ? 'TM' : 'エキシビジョン'), ev.kind === 'tm' ? 'トレーニングマッチ' : ev.title));
            return h('td', null, opts.editable && st.moveSel
              ? h('button', { class: 'cell empty-cell', type: 'button', onclick: () => opts.onPick(null, s, c) }, 'ここへ移動')
              : !ro() && rowTime != null && !opts.breaks ? h('button', { class: 'cell empty-cell add-tm no-print', type: 'button', title: 'この時間・コートにトレーニングマッチを入れる', onclick: () => openEventEditor(data.tournament, cat, null, 'tm', reload, { day: d, start: rowTime, court: c }) }, h('span', { class: 'add-tm-l' }, '＋ TM'))
                : h('div', { class: 'cell empty-cell', style: { cursor: 'default' } }, '－'));
          }
          const home = sideInfo(m, 'home', fakeCat, cache).text;
          const away = sideInfo(m, 'away', fakeCat, cache).text;
          const sc = m.status !== 'none' && m.home_score != null ? `　${m.home_score}-${m.away_score}` : '';
          const clickable = opts.onPick && (opts.editable || (opts.live && m.status === 'none'));
          // 開催中の当日：いまそのコートで行っている試合と、遅れている試合に印（結果の入り方から判断）
          const now = data.tournament && data.tournament.status === 'live' && !opts.breaks ? statusOf(m, cat, data.tournament).key : null;
          return h('td', null, h(clickable ? 'button' : 'div', {
            class: `cell${st.moveSel === m.id ? ' selected' : ''}${warnIds.has(m.id) ? ' warn' : ''}${now === 'playing' ? ' now' : now === 'late' ? ' late' : ''}`,
            type: clickable ? 'button' : null,
            onclick: clickable ? () => opts.onPick(m, s, c) : null,
            'aria-pressed': clickable && opts.editable ? String(st.moveSel === m.id) : null,
          },
          h('span', { class: 'cl' }, `${m.label}${m.start_min !== rowTime || m.time_changed ? `　${toHHMM(m.start_min)}` : ''}${m.status === 'confirmed' ? '　確定' : m.status === 'provisional' ? '　仮登録' : ''}`,
            now === 'playing' ? h('span', { class: 'now-tag' }, '試合中') : now === 'late' ? h('span', { class: 'now-tag' }, '遅れ') : null),
          `${home} - ${away}${sc}`));
        })));
    }
    if (!opts.breaks) for (const ev of (cat.events || []).filter((x) => !shownEv.has(x.id))) rows.push(evRow(ev));
    return h('table', { class: 'sched' },
      h('thead', null, h('tr', null, h('th', null, '時刻'), Array.from({ length: cfg.courts }, (_, c) => h('th', null, courtName(cfg, c))))),
      h('tbody', null, rows));
  }

  // ----- 当日の遅延調整 -----

  // 時間の調整：全コートをまとめてずらす／試合時間を変えて組み直す／終わらなかった試合を翌日に移す
  // 時間の調整（画面は web-ops.js。スマートフォンの運営画面と共通）
  function openRetime(cat) { return opsRetime(data.tournament, cat, reload); }

  // 流れた試合を、そのコートの最後に回す（ほかの試合の時刻はそのまま。「元に戻す」は時間の調整から）
  async function openToEnd(cat, m) {
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/retime`, { op: 'toend', matchId: m.id, dryRun: true }));
    if (!r) return;
    const x = r.changes.find((c) => c.id === m.id);
    const names = { teams: teamMap(cat), codes: codeMap(cat) };
    const content = h('div', null,
      h('p', { style: { marginTop: 0 } }, `「${sideInfo(m, 'home', cat, names).text} - ${sideInfo(m, 'away', cat, names).text}」を、${courtName(cat.config, m.court)}の最後に回します。`),
      x ? h('p', null, h('b', null, `${toHHMM(x.before)} → ${toHHMM(x.after)}`)) : null,
      h('p', { class: 'muted small' }, 'ほかの試合の時刻は変わりません。このコートのあとの試合を前に詰めたいときは、続けて「このコートの時間をずらす」でマイナスの分数を入れてください。間違えたときは「時間の調整」の「直前の調整を元に戻す」で戻せます。'),
      warningsList(r.warnings));
    modal({ title: 'コートの最後に回す', content, actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '最後に回す', kind: 'btn-primary', onClick: async () => {
      if (await run(() => api('POST', `/api/admin/categories/${cat.id}/retime`, { op: 'toend', matchId: m.id }), '最後に回しました')) await reload();
    } }] });
  }

  function openDelay(cat, m) {
    const content = h('div');
    let minutes = 10;
    const names = teamMap(cat);
    const step1 = () => mount(content,
      h('p', { style: { marginTop: 0 } }, `${courtName(cat.config, m.court)}の ${toHHMM(m.start_min)}「${sideInfo(m, 'home', cat, { teams: names, codes: codeMap(cat) }).text} - ${sideInfo(m, 'away', cat, { teams: names, codes: codeMap(cat) }).text}」以降の試合をまとめてずらします。`),
      h('div', { class: 'row' }, [-10, -5, 5, 10, 15, 20, 30].map((v) => h('button', { class: 'btn btn-sm', type: 'button', 'aria-pressed': String(v === minutes), onclick: () => { minutes = v; step1(); } }, v > 0 ? `+${v}分` : `${v}分`))),
      h('label', { class: 'field', style: { marginTop: '12px' } }, h('span', null, 'ずらす時間（分・マイナスで前倒し）'),
        h('input', { type: 'number', value: minutes, min: -240, max: 240, oninput: (e) => { minutes = Number(e.target.value); } })),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'キャンセル'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: check }, '確認する')));

    const check = async () => {
      const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/delay`, { matchId: m.id, minutes, dryRun: true }));
      if (!r) return;
      if (r.needsLunchChoice) return lunchChoice(r.options);
      mount(content,
        h('p', { style: { marginTop: 0 } }, `${r.changes.length}試合の開始時刻を${minutes > 0 ? `${minutes}分遅らせます` : `${-minutes}分早めます`}。`),
        warningsList(r.warnings),
        h('div', { class: 'actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: step1 }, '戻る'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => applyDelay() }, 'ずらす')));
    };

    const lunchChoice = (o) => mount(content,
      h('p', { style: { marginTop: 0 } }, 'この変更は昼休憩にかかります。どちらにしますか。'),
      h('button', { class: 'choice', type: 'button', onclick: () => applyDelay('shorten') },
        h('strong', null, '昼休憩を短くする'),
        h('span', null, `昼休憩 ${o.shorten.lunchBefore}分 → ${o.shorten.lunch}分、午後の開始 ${toHHMM(o.shorten.pmStart)}${o.shorten.pmShift ? `（${o.shorten.pmShift}分遅れ）` : '（定刻）'}`),
        warningsList(o.shorten.warnings)),
      h('button', { class: 'choice', type: 'button', onclick: () => applyDelay('shift') },
        h('strong', null, '午後の試合もずらす'),
        h('span', null, `昼休憩 ${o.shift.lunch}分のまま、午後の開始 ${toHHMM(o.shift.pmStart - o.shift.pmShift)} → ${toHHMM(o.shift.pmStart)}`),
        warningsList(o.shift.warnings)),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: step1 }, '戻る')));

    const applyDelay = async (lunchMode) => {
      const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/delay`, { matchId: m.id, minutes, lunchMode }));
      if (r) { toast(`${r.changed}試合の時刻を変更しました`); dlg.close(); await reload(); }
    };

    const dlg = modal({ title: '試合の時間をずらす', content });
    step1();
  }

  // ----- 結果 -----

  function resultsTab(t, cat) {
    const cache = { teams: teamMap(cat), codes: codeMap(cat) };
    const len = matchLength(cat.config);
    const today = todayStr();
    const filters = [['pending', '要対応'], ['provisional', '仮登録'], ['all', 'すべて'], ['confirmed', '確定済み']];
    const overdue = (m) => t.status === 'live' && m.status !== 'confirmed' && (() => {
      const date = dayDate(cat, dayOf(cat.config, m.slot), t);
      return date && (date < today || (date === today && nowMin() >= m.start_min + matchLengthFor(cat.config, m)));
    })();
    const list = [...cat.matches].sort((a, b) => absMin(cat.config, a) - absMin(cat.config, b) || a.court - b.court).filter((m) => {
      if (st.resultFilter === 'pending') return m.status !== 'confirmed';
      if (st.resultFilter === 'provisional') return m.status === 'provisional';
      if (st.resultFilter === 'confirmed') return m.status === 'confirmed';
      return true;
    });
    const provisional = cat.matches.filter((m) => m.status === 'provisional');
    const picked = new Set(provisional.map((m) => m.id));

    return h('div', null,
      t.status !== 'live' && t.status !== 'finished' ? h('p', { class: 'notice' }, '大会当日は「大会の状態」を「開催中」にしてください。確定待ちの強調表示と時間調整が使えるようになります。') : null,
      h('div', { class: 'chips' }, filters.map(([k, label]) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(st.resultFilter === k), onclick: () => { st.resultFilter = k; render(); } }, label))),
      provisional.length ? h('section', { class: 'panel', style: { marginTop: '8px' } },
        h('div', { class: 'row' },
          h('strong', null, `仮登録が ${provisional.length} 試合あります`),
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async () => {
            const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/confirm`, { matchIds: [...picked] }));
            if (r) { toast(r.skipped ? `${r.confirmed}試合を確定しました（PK未入力の${r.skipped}試合は確定していません）` : `${r.confirmed}試合を確定しました`); await reload(); }
          } }, 'チェックした試合をまとめて確定')),
        h('p', { class: 'muted small', style: { margin: '4px 0 0' } }, '下の一覧のチェックを外した試合は確定されません。')) : null,
      h('div', { style: { marginTop: '10px' } }, list.length ? list.map((m) => resultRow(t, cat, m, cache, overdue(m), picked))
        : h('p', { class: 'empty' }, st.resultFilter === 'pending' ? 'すべての試合が確定しています' : '該当する試合はありません')));
  }

  // 全試合が終わったチーム（閉会前の確認用）
  function finishCard(cat, card) {
    const wd = ((data.tournament.settings || {}).withdrawn || {})[cat.id] || [];
    const v = finishedTeamsView(cat, wd);
    return v ? card(v.title, v.body) : null;
  }

  // 結果報告のお願い：送る試合（チーム）を選び、文面を直してからLINEで送る・コピーする
  function openLateLine(late, lineText, nm, cfg) {
    const picked = new Set(late.map((m) => m.id));
    let edited = false;
    const ta = h('textarea', { rows: 10, style: { width: '100%', fontSize: '0.9rem' }, 'aria-label': '送る文', oninput: () => { edited = true; } });
    const refill = () => { ta.value = lineText(late.filter((m) => picked.has(m.id))); edited = false; };
    const list = h('div', { class: 'late-pick' }, late.map((m) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: true, onchange: async (e) => {
        if (e.target.checked) picked.add(m.id); else picked.delete(m.id);
        if (edited && !(await confirmDialog('文を作り直します', '選んだ試合に合わせて文を作り直すと、手で直した部分は消えます。', '作り直す'))) return;
        refill();
      } }),
      `${toHHMM(m.start_min)} ${courtName(cfg, m.court)}　${nm(m, 'home')} − ${nm(m, 'away')}`)));
    refill();
    modal({
      title: '結果報告のお願いを送る',
      content: h('div', { class: 'stack' },
        h('p', { class: 'muted small', style: { margin: 0 } }, '送る試合を選んでください。文はそのまま直せます。'),
        list, ta),
      actions: [{ label: '閉じる', kind: 'btn-ghost' },
        { label: '文をコピー', onClick: async () => { await copyText(ta.value); return true; } },
        { label: 'LINEで送る', kind: 'btn-line', onClick: async () => {
          if (!picked.size && !edited) { toast('送る試合を選んでください', true); return true; }
          window.open(lineShareUrl(ta.value), '_blank', 'noopener'); return true;
        } }] });
  }

  function resultRow(t, cat, m, cache, isOverdue, picked) {
    const home = sideInfo(m, 'home', cat, cache);
    const away = sideInfo(m, 'away', cat, cache);
    const ready = !home.placeholder && !away.placeholder;
    const locked = m.status === 'confirmed';
    let editing = !locked;
    const f = { home_score: m.home_score ?? '', away_score: m.away_score ?? '', home_pk: m.home_pk ?? '', away_pk: m.away_pk ?? '', forfeit: m.forfeit || '' };
    const row = h('div', { class: `result-row${isOverdue ? ' overdue' : ''}${m.status === 'provisional' ? ' provisional' : ''}${m.ref_conflict ? ' conflict' : ''}` });

    const draw = () => {
      const isKo = m.stage === 'knockout' && !isRankLeague(m); // 決勝の段のリーグ戦は引き分けあり（PK戦なし）
      const tie = f.home_score !== '' && String(f.home_score) === String(f.away_score);
      const numIn = (key, cls, label) => h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 2, autocomplete: 'off', class: cls, value: f[key], disabled: !editing || !ready || !!f.forfeit, 'aria-label': label,
        onfocus: (e) => e.target.select(),
        oninput: (e) => { const c = cleanScore(e.target.value); if (e.target.value !== c) e.target.value = c; f[key] = c; if (key === 'home_score' || key === 'away_score') showPk(); } });
      // PK戦の欄は場所を空けたまま見せる・隠すだけ（入力中に画面がずれないように）
      const showPk = () => { const pk = row.querySelector('.rs.pk-row'); if (!pk) return; const on = f.home_score !== '' && String(f.home_score) === String(f.away_score); pk.classList.toggle('is-off', !on); pk.querySelectorAll('input').forEach((x) => { x.disabled = !on || !editing; }); };
      let saving = false; // 二度押しを防ぐ
      const save = async (confirm) => {
        if (saving) return; saving = true;
        const r = await run(() => api('POST', `/api/admin/matches/${m.id}/result`, { ...f, forfeit: f.forfeit || null, confirm }));
        saving = false;
        if (r) { toast(r.unchanged ? '同じ結果のため、変更はありません' : confirm ? '確定しました' : '保存しました'); await reload(); }
      };
      mount(row,
        h('div', { class: 'rl' },
          m.status === 'provisional' ? h('input', { type: 'checkbox', checked: picked.has(m.id), 'aria-label': 'まとめて確定の対象', style: { width: '20px', height: '20px', accentColor: 'var(--pitch)' },
            onchange: (e) => { if (e.target.checked) picked.add(m.id); else picked.delete(m.id); } }) : null,
          h('div', { class: 'rt' }, toHHMM(m.start_min)),
          h('div', { class: 'muted small' }, courtName(cat.config, m.court))),
        h('div', { class: 'ri' },
          h('div', { class: 'row small' },
            dayTotal(cat.config) > 1 ? h('span', { class: 'tag' }, dayLabel(cat, dayOf(cat.config, m.slot), t, true)) : null,
            h('span', null, m.label),
            locked ? h('span', { class: 'tag done' }, '確定') : m.status === 'provisional' ? h('span', { class: 'tag wait' }, m.reported_pic ? h('img', { class: 'rep-pic', src: m.reported_pic, alt: '' }) : null, `仮登録：${m.updated_by || ''} ${formatUpdated(m.updated_at)}`) : h('span', { class: 'tag' }, '未登録'),
            isOverdue ? h('span', { class: 'tag alert' }, '確定待ち') : null,
            m.time_changed ? h('span', { class: 'tag changed' }, '時間変更') : null,
            m.corrected ? h('span', { class: 'tag' }, '修正済み') : null,
            m.ref_conflict ? h('span', { class: 'tag alert' }, '予選結果の変更で対戦チームが変わっています。結果を見直してください') : null),
          h('div', { class: 'rs rs-score' },
            h('strong', { class: 'rn', style: { textAlign: 'right', color: home.placeholder ? 'var(--ink-2)' : null } }, refBadge(cat, m, 'home'), home.text),
            numIn('home_score', '', `${home.text}の得点`), h('span', null, '-'), numIn('away_score', '', `${away.text}の得点`),
            h('strong', { class: 'rn', style: { color: away.placeholder ? 'var(--ink-2)' : null } }, away.text, refBadge(cat, m, 'away'))),
          isKo && ready && !f.forfeit ? h('div', { class: `rs small pk-row${tie ? '' : ' is-off'}` }, h('span', null, 'PK'), numIn('home_pk', 'pk', 'PK（左）'), h('span', null, '-'), numIn('away_pk', 'pk', 'PK（右）')) : null,
          ready ? h('div', { class: 'rs' },
            editing ? h('select', { style: { width: 'auto', minHeight: '36px' }, 'aria-label': '不戦勝', onchange: (e) => { f.forfeit = e.target.value; draw(); } },
              h('option', { value: '' }, '通常の試合'),
              h('option', { value: 'home', selected: f.forfeit === 'home' }, `${home.text} の不戦勝`),
              h('option', { value: 'away', selected: f.forfeit === 'away' }, `${away.text} の不戦勝`)) : null,
            h('span', { class: 'spacer' }),
            editing ? h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => save(true) }, locked ? '修正を確定' : 'この結果で確定') : null,
            !locked && editing && m.status === 'none' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => save(false) }, '仮で保存') : null,
            locked && !editing ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { editing = true; draw(); } }, '修正する') : null,
            locked ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
              if (!(await confirmDialog('確定を取り消します', '閲覧ページから結果が消え、仮登録に戻ります。', '取り消す', true))) return;
              if (await run(() => api('POST', `/api/admin/matches/${m.id}/reopen`), '仮登録に戻しました')) await reload();
            } }, '確定を取り消す') : null,
            m.status === 'provisional' ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
              if (await run(() => api('POST', `/api/admin/matches/${m.id}/clear`), '未登録に戻しました')) await reload();
            } }, '入力を消す') : null,
            t.status === 'live' && m.status === 'none' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openDelay(cat, m) }, '時間をずらす') : null,
            t.status === 'live' && m.status === 'none' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openToEnd(cat, m) }, '最後に回す') : null,
            !locked && !ro() && (t.status === 'published' || t.status === 'live') ? h('button', { class: 'btn btn-sm btn-line', type: 'button', title: 'この試合だけの入力ページのリンクを、LINEで審判やチームに送ります',
              onclick: () => openReportLink({ t, m, home: home.text, away: away.text, when: `${dayTotal(cat.config) > 1 ? `${dayLabel(cat, dayOf(cat.config, m.slot), t, true)} ` : ''}${toHHMM(m.start_min)} ${courtName(cat.config, m.court)}`, onChange: reload }) }, '報告リンク') : null)
            : h('p', { class: 'muted small', style: { margin: 0 } }, '対戦チームが決まると入力できます')));
      showPk();
    };
    draw();
    return row;
  }

  // ----- 順位 -----

  function standingsTab(t, cat) {
    const tm = teamMap(cat);
    const lotteryPanels = Object.entries(cat.standings || {}).filter(([, s]) => s.needsLottery || s.rows.some((r) => r.lottery)).map(([g, s]) => {
      const order = s.rows.filter((r) => r.tied || r.lottery).map((r) => r.teamId);
      const list = h('div', { class: 'stack' });
      const drawList = () => mount(list, order.map((tid, i) => h('div', { class: 'row' },
        h('span', { class: 'num', style: { width: '28px', fontWeight: 700 } }, i + 1), h('span', null, tm[tid]?.name), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '上へ', disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; drawList(); } }, '↑'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': '下へ', disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; drawList(); } }, '↓'))));
      drawList();
      const how = manualLabel(cat.config);
      const word = how === '本部で決定' ? '本部の決定' : how;
      return h('section', { class: 'panel' },
        h('h2', { style: { marginBottom: '6px' } }, `${cat.standings[g] && cat.standings[g].placement ? g : `${g}組`}の${word}結果`),
        h('p', { class: 'muted small', style: { marginTop: 0 } }, how === 'じゃんけん' ? '並んだチームを、代表者によるじゃんけんの結果どおりの順番に並べて保存してください。'
          : how === '抽選' ? '並んだチームを、抽選の結果どおりの順番に並べて保存してください。'
            : '判定順で決まらなかったチームです。本部で決めた順番に並べて保存してください（判定順に抽選・じゃんけんを入れると、その結果として表示されます）。'),
        list,
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: async () => {
            if (await run(() => api('POST', `/api/admin/categories/${cat.id}/lottery`, { group: g, order }), `${word}結果を保存しました`)) await reload();
          } }, `${word}結果を保存`),
          s.rows.some((r) => r.lottery) ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
            if (await run(() => api('POST', `/api/admin/categories/${cat.id}/lottery`, { group: g, order: [] }), `${word}結果を消しました`)) await reload();
          } }, `${word}結果を消す`) : null));
    });
    const ctx = { tournament: t, myTeam: null };
    return h('div', null,
      cat.config.format !== 'knockout' ? standingsView(cat, ctx) : null,
      lotteryPanels.length ? h('div', { style: { marginTop: '12px' } }, lotteryPanels) : null,
      cat.config.format !== 'league' ? h('section', { style: { marginTop: '16px' } }, h('h2', null, 'トーナメント'), bracketView(cat, ctx)) : null);
  }
}
