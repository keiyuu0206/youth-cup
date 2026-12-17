import { h, toHHMM, todayStr, nowMin, icon, formatDate, fitView } from './web-ui.js';

export const matchLength = (cfg) => {
  const n = cfg.periods || 2;
  return cfg.halfMinutes * n + (n > 1 ? cfg.halftimeMinutes * (n - 1) : 0);
};
export function matchLengthFor(cfg, m) {
  if (m && m.stage === 'knockout' && cfg.koTiming && cfg.koTiming.enabled && cfg.format === 'league_knockout') return matchLength({ ...cfg, ...cfg.koTiming });
  return matchLength(cfg);
}
export const courtName = (cfg, i) => (cfg.courtNames && cfg.courtNames[i]) || `${String.fromCharCode(65 + i)}コート`;

// 複数日開催
export const dayOf = (cfg, slot) => (cfg.dayBreakSlots || []).filter((b) => slot >= b).length;
export const dayTotal = (cfg) => (cfg.dayBreakSlots || []).length + 1;
export const absMin = (cfg, m) => dayOf(cfg, m.slot) * 1440 + m.start_min;
export function dayDate(cat, d, tournament) {
  const picked = cat.config.dayDates || [];
  if (picked[d]) return picked[d];
  if (!d) return tournament.date || null;
  const x = (cat.config.extraDays || [])[d - 1];
  return (x && x.date) || null;
}
export function dayLabel(cat, d, tournament, short = false) {
  const date = dayDate(cat, d, tournament);
  if (!date) return `${d + 1}日目`;
  const dt = new Date(`${date}T00:00:00`);
  const md = `${dt.getMonth() + 1}/${dt.getDate()}（${'日月火水木金土'[dt.getDay()]}）`;
  return short ? `${d + 1}日目 ${md}` : `${d + 1}日目　${formatDate(date)}`;
}
// 今日が何日目か（無ければ -1）
export function todayIndex(cat, tournament) {
  const t = todayStr();
  for (let d = 0; d < dayTotal(cat.config); d++) if (dayDate(cat, d, tournament) === t) return d;
  return -1;
}

export const teamMap = (cat) => Object.fromEntries(cat.teams.map((t) => [t.id, t]));
export const codeMap = (cat) => Object.fromEntries(cat.matches.filter((m) => m.code).map((m) => [m.code, m]));

export const TIEBREAK_LABEL = { points: '勝点', gd: '得失点差', gf: '総得点', h2h: '当該チーム間の対戦成績', janken: '代表者によるじゃんけん', lottery: '抽選' };
// 本部で決める方法の呼び名（判定順で最初に出てくるもの。どちらも無ければ「本部で決定」）
export function manualLabel(cfg) {
  const first = (cfg.tiebreak || []).find((k) => k === 'janken' || k === 'lottery');
  return first === 'janken' ? 'じゃんけん' : first === 'lottery' ? '抽選' : '本部で決定';
}

export function refText(ref, byCode) {
  if (!ref) return '未定';
  if (ref.t === 'grp') return `${ref.g}組${ref.r}位`;
  if (ref.t === 'win' || ref.t === 'lose') {
    const m = byCode[ref.m];
    return `${m ? m.label : ref.m}の${ref.t === 'win' ? '勝者' : '敗者'}`;
  }
  return '未定';
}

// 棄権したチームの空いた試合を「トレーニングマッチ」として表示する（順位は不戦勝のまま）
export const TM_NAME = 'トレーニングマッチ';
// 棄権したチーム（一覧・順位表・試合に「棄権」と出す）
export const isWithdrawn = (cat, id) => !!id && ((cat && cat.withdrawn_teams) || []).includes(id);
const wdBadge = () => h('span', { class: 'wd-badge' }, '棄権');
// 棄権チームはどの試合も不戦敗なので、組の最下位から入るトーナメントの枠と、そこから負けて進む枠は前もって決まる。
// まだチームが入っていない枠も先回りしてTMにする（試合ID → 棄権チームの側）
const tmProjCache = new WeakMap();
function tmProjection(cat) {
  if (tmProjCache.has(cat)) return tmProjCache.get(cat);
  const out = new Map();
  const list = (cat && cat.tm_teams) || [];
  if (list.length) {
    const teams = cat.teams || [];
    const ko = (cat.matches || []).filter((m) => m.stage === 'knockout' && (m.status !== 'confirmed' || m.forfeit));
    for (const W of list) {
      const t = teams.find((x) => x.id === W);
      const g = t && t.group_label;
      const size = g ? teams.filter((x) => x.group_label === g).length : 0;
      const has = new Set(); // Wが入る（入る予定の）試合の code
      for (let pass = 0, changed = true; changed && pass < 20; pass++) {
        changed = false;
        for (const m of ko) {
          for (const side of ['home', 'away']) {
            if (out.get(m.id) === side) continue;
            const id = side === 'home' ? m.home_team_id : m.away_team_id;
            const r = side === 'home' ? m.home_ref : m.away_ref;
            const hit = id ? id === W
              : !!r && ((r.t === 'grp' && g && r.g === g && Number(r.r) === size) || (r.t === 'lose' && has.has(r.m)));
            if (hit && !out.has(m.id)) { out.set(m.id, side); if (m.code) has.add(m.code); changed = true; }
          }
        }
      }
    }
  }
  tmProjCache.set(cat, out);
  return out;
}
export function tmSide(m, cat) {
  const list = (cat && cat.tm_teams) || [];
  if (!list.length) return null;
  if (m.forfeit) {
    const loser = m.forfeit === 'home' ? 'away' : 'home';
    if (list.includes(loser === 'home' ? m.home_team_id : m.away_team_id)) return loser;
  }
  if (m.stage === 'knockout') return tmProjection(cat).get(m.id) || null;
  return null;
}
export function sideInfo(m, side, cat, cache = {}) {
  const tm = cache.teams || teamMap(cat);
  const id = side === 'home' ? m.home_team_id : m.away_team_id;
  if (tmSide(m, cat) === side) {
    const opp = ((cat && cat.tm_opp) || {})[m.id];
    if (!opp) return { team: null, text: '練習試合の相手（当日お知らせします）', placeholder: true, tm: true };
    const same = Object.values(tm).find((x) => x.name === opp); // 大会に出ているチームならロゴも出す
    return { team: same || { name: opp }, text: opp, placeholder: false, tm: true };
  }
  if (id && tm[id]) return { team: tm[id], text: tm[id].name, placeholder: false };
  const ref = side === 'home' ? m.home_ref : m.away_ref;
  return { team: null, text: refText(ref, cache.codes || codeMap(cat)), placeholder: true };
}

export function winnerSide(m) {
  if (m.home_score == null || m.away_score == null) return null;
  if (m.forfeit) return m.forfeit;
  if (m.home_score !== m.away_score) return m.home_score > m.away_score ? 'home' : 'away';
  if (m.home_pk != null && m.away_pk != null && m.home_pk !== m.away_pk) return m.home_pk > m.away_pk ? 'home' : 'away';
  return null;
}

// そのコート・その日で、まだ結果が入っていない（仮登録も含まない）一番早い試合
function currentOnCourt(m, cat) {
  let cur = null;
  const d = dayOf(cat.config, m.slot);
  for (const x of cat.matches || []) {
    if (x.court !== m.court || x.status !== 'none' || dayOf(cat.config, x.slot) !== d || tmSide(x, cat)) continue;
    if (!cur || x.start_min < cur.start_min) cur = x;
  }
  return cur;
}

export function statusOf(m, cat, tournament) {
  if (tmSide(m, cat)) return { key: 'tm', label: '順位に関係なし', cls: 'st-tm' };
  if (m.status === 'confirmed') return { key: 'confirmed', label: '終了', cls: 'done' };
  if (m.status === 'provisional') return { key: 'provisional', label: '結果待ち', cls: 'wait' };
  const today = todayStr();
  const end = m.start_min + matchLengthFor(cat.config, m);
  const date = dayDate(cat, dayOf(cat.config, m.slot), tournament);
  if (date && date < today) return { key: 'waiting', label: '結果待ち', cls: 'wait' };
  if (date === today && tournament.status === 'live') {
    const n = nowMin();
    // 時計だけでなく、結果の入り方からコートの進み具合を見る：
    // そのコートで結果がまだ入っていない一番早い試合＝いまそのコートで行っている試合。
    // それが予定より長引いている（予定の終わりから40分以内）あいだは、その試合を「試合中」、
    // 予定の時刻を過ぎた後の試合を「遅れ」と出す。40分を過ぎたら結果の入れ忘れとみなし、時計どおりに出す
    const cur = currentOnCourt(m, cat);
    if (cur && n >= cur.start_min) {
      const curEnd = cur.start_min + matchLengthFor(cat.config, cur);
      if (n - curEnd <= 40) {
        if (cur.id === m.id) return { key: 'playing', label: '試合中', cls: 'live', late: Math.max(0, n - end) };
        if (n >= m.start_min) return { key: 'late', label: '遅れています', cls: 'late', late: n - m.start_min };
        return { key: 'upcoming', label: toHHMM(m.start_min), cls: '' };
      }
    }
    if (n >= m.start_min && n < end) return { key: 'playing', label: '試合中', cls: 'live' };
    if (n >= end) return { key: 'waiting', label: '結果待ち', cls: 'wait' };
  }
  return { key: 'upcoming', label: toHHMM(m.start_min), cls: '' };
}

// エンブレム。ロゴが無ければチーム名の頭文字と、名前から決まる色で丸いマークを作る
function hue(s) {
  let x = 0;
  for (const ch of s) x = (x * 31 + ch.codePointAt(0)) % 3600;
  return x % 360;
}
export function crest(team, size = 28) {
  const box = `width:${size}px;height:${size}px;`;
  if (team && team.logo) return h('img', { class: 'crest', src: team.logo, alt: '', width: size, height: size, style: box });
  if (!team) return h('span', { class: 'crest crest-ph', 'aria-hidden': 'true', style: `${box}font-size:${Math.round(size * 0.4)}px` }, '?');
  const ch = [...team.name.replace(/^(FC|SC|JFC|SSS|SSC)\s*/i, '').trim()][0] || [...team.name][0];
  return h('span', { class: 'crest', 'aria-hidden': 'true', style: `${box}font-size:${Math.round(size * 0.42)}px;--h:${hue(team.name)}` }, ch);
}

// 旧呼び出し互換（管理画面などで使う場合のため）
export function scoreEl(m, { showProvisional = false } = {}) {
  const visible = m.status === 'confirmed' || (showProvisional && m.status === 'provisional');
  if (!visible || m.home_score == null) return h('span', { class: 'mc-score' }, '-');
  return h('span', { class: 'mc-score' }, `${m.home_score} - ${m.away_score}`);
}

// ===== 審判の割り振り =====
// 試合をする2チームのどちらかが審判を担当する。各チームの担当回数が均等になるよう、試合の順に割り振る。
// 日程と組み合わせから毎回同じ結果を計算する（データベースには書き込まない）。
//   one    ：1試合を1チームが担当（マーク「審」）
//   halves ：前半・後半を両チームで分担。どちらが前半かを均等に（マーク「前審」「後審」）
let REF_MODE = 'none';
export const setRefereeMode = (mode) => { REF_MODE = ['one', 'halves', 'left'].includes(mode) ? mode : 'none'; };
export const refereeMode = () => REF_MODE;
export const REF_MODES = { none: '表示しない', left: '一覧の左側（上側）のチームが担当', one: '1試合を1チームが担当（アプリが均等に割り振る）', halves: '前半・後半で分担（どちらが前半かを均等に）' };
const REF_CACHE = new WeakMap();
export function refereePlan(cat) {
  if (REF_MODE === 'none' || !cat || !cat.matches) return null;
  const hit = REF_CACHE.get(cat);
  if (hit && hit.mode === REF_MODE) return hit.plan;
  const list = cat.matches.filter((m) => m.home_team_id && m.away_team_id)
    .sort((a, b) => a.slot - b.slot || a.court - b.court || String(a.code || a.id).localeCompare(String(b.code || b.id)));
  const duty = {}, played = {}, plan = {};
  // 左側（ホーム）のチームが担当：組み合わせの左右がそのまま審判の割り当てになる（左右はタップで入れ替えられる）
  if (REF_MODE === 'left') {
    for (const m of list) plan[m.id] = { home: '審' };
    REF_CACHE.set(cat, { mode: REF_MODE, plan });
    return plan;
  }
  let flip = false;
  for (const m of list) {
    const hId = m.home_team_id, aId = m.away_team_id;
    // それまでの試合だけを見て、試合数の半分に比べて担当が少ないほうを選ぶ（同じときは交互に）。
    // 後の試合の情報を使わないので、トーナメントの組み合わせが決まっても、それまでの試合の審判は変わらない
    const defH = (duty[hId] || 0) - (played[hId] || 0) / 2;
    const defA = (duty[aId] || 0) - (played[aId] || 0) / 2;
    let side;
    if (defH < defA) side = 'home'; else if (defA < defH) side = 'away'; else { flip = !flip; side = flip ? 'home' : 'away'; }
    duty[side === 'home' ? hId : aId] = (duty[side === 'home' ? hId : aId] || 0) + 1;
    played[hId] = (played[hId] || 0) + 1; played[aId] = (played[aId] || 0) + 1;
    plan[m.id] = REF_MODE === 'one' ? { [side]: '審' } : { [side]: '前審', [side === 'home' ? 'away' : 'home']: '後審' };
  }
  REF_CACHE.set(cat, { mode: REF_MODE, plan });
  return plan;
}
// その試合・そのチームのマーク（'審'・'前審'・'後審'、無ければ空）
export const refereeText = (cat, m, side) => { const p = refereePlan(cat); return (p && p[m.id] && p[m.id][side]) || ''; };
export const refBadge = (cat, m, side) => { const t = refereeText(cat, m, side); return t ? h('span', { class: `ref-mark${t === '審' ? '' : ' half'}`, title: t === '審' ? '審判を担当' : t === '前審' ? '前半の審判を担当' : '後半の審判を担当' }, t) : null; };
// チームごとの担当回数（割り振りの確認用）
export function refereeCounts(cat) {
  const p = refereePlan(cat) || {};
  const out = {};
  for (const m of cat.matches) {
    if (!p[m.id]) continue;
    for (const side of ['home', 'away']) {
      const id = side === 'home' ? m.home_team_id : m.away_team_id;
      const t = p[m.id][side];
      out[id] = out[id] || { one: 0, first: 0, second: 0, played: 0 };
      out[id].played++;
      if (t) out[id][t === '審' ? 'one' : t === '前審' ? 'first' : 'second']++;
    }
  }
  return out;
}

export function matchCard(m, cat, ctx) {
  const cache = ctx.cache || {};
  const st = statusOf(m, cat, ctx.tournament);
  const mineMatch = ctx.myTeam && (m.home_team_id === ctx.myTeam || m.away_team_id === ctx.myTeam);
  // TMの試合はスコア（不戦勝の3-0）を出さず「TM」とだけ表示する。順位表には不戦勝として入る
  const showScore = (m.status === 'confirmed' || (ctx.showProvisional && m.status === 'provisional')) && !tmSide(m, cat);
  const w = showScore ? winnerSide(m) : null;

  const row = (side) => {
    const info = sideInfo(m, side, cat, cache);
    const id = side === 'home' ? m.home_team_id : m.away_team_id;
    const score = showScore ? (side === 'home' ? m.home_score : m.away_score) : null;
    const pk = showScore && m.home_pk != null ? (side === 'home' ? m.home_pk : m.away_pk) : null;
    const cls = w ? (w === side ? 'win' : 'lose') : '';
    return h('div', { class: `mc-row ${cls}` },
      crest(info.team, 28),
      h('span', { class: `mc-name${info.placeholder ? ' ph' : ''}` }, info.text, !info.tm && isWithdrawn(cat, id) ? wdBadge() : null, refBadge(cat, m, side), id && id === ctx.myTeam ? icon('star') : null),
      h('span', { class: 'mc-score' }, score ?? '', pk != null ? h('small', null, `PK${pk}`) : null));
  };

  const status = st.key === 'playing'
    ? h('span', { class: 'mc-st live' }, h('i', { class: 'dot pulse' }), '試合中')
    : st.key === 'late' ? h('span', { class: 'mc-st late' }, '遅れています')
      : h('span', { class: `mc-st ${st.cls}` }, st.label);

  // TMの試合：なぜ練習試合なのかを1行で添える
  const tmS = tmSide(m, cat);
  const tmNote = tmS ? (() => {
    const gone = (cache.teams || teamMap(cat))[(tmS === 'home' ? m.home_team_id : m.away_team_id) || (cat.tm_teams || [])[0]];
    return h('p', { class: 'mc-tm-note' }, `${gone ? gone.name : '対戦チーム'}の欠場のため、練習試合（トレーニングマッチ）を行います。結果は順位に入りません。`);
  })() : null;
  return h('article', { class: `mc${mineMatch ? ' is-mine' : ''}${tmS ? ' mc-tm' : ''}`, 'aria-label': `${m.label} ${sideInfo(m, 'home', cat, cache).text} 対 ${sideInfo(m, 'away', cat, cache).text}` },
    h('div', { class: 'mc-meta' },
      h('span', { class: 'mc-court' }, courtName(cat.config, m.court)),
      h('span', null, m.label),
      tmSide(m, cat) ? h('span', { class: 'flag flag-tm' }, 'トレーニングマッチ') : m.forfeit && showScore ? h('span', { class: 'flag' }, '不戦勝') : null,
      m.time_changed ? h('span', { class: 'flag changed' }, '時間変更') : null,
      m.corrected && m.status === 'confirmed' ? h('span', { class: 'flag', title: '確定した後に、結果（得点）が訂正されました' }, '結果訂正') : null,
      status),
    row('home'), row('away'), tmNote);
}

// ----- エキシビジョン・余興の枠と、空いたコートのトレーニングマッチ（順位には入らない） -----
export const eventsOf = (cat) => (cat && cat.events) || [];
export const evAbs = (ev) => ev.day * 1440 + ev.start;
export const evTime = (ev) => `${toHHMM(ev.start)}〜${toHHMM(ev.start + ev.len)}`;
export const evCovers = (ev, c) => ev.scope === 'all' || ev.courts.includes(c);
export const evGap = (ev) => (ev.kind !== 'tm' && ev.gap ? `終了後${ev.gap}分あけて再開` : '');
export const evCourts = (cfg, ev) => (ev.scope === 'all' ? ((cfg.courts || 1) > 1 && ev.courts.length < cfg.courts ? `全体（会場：${ev.courts.map((c) => courtName(cfg, c)).join('・')}）` : '全体') : ev.courts.length >= (cfg.courts || 1) && (cfg.courts || 1) > 1 ? '全コート' : ev.courts.map((c) => courtName(cfg, c)).join('・'));
export function evSide(cat, v, cache = {}) {
  if (!v) return { text: '未定', team: null };
  if (v.id) { const tm = (cache.teams || teamMap(cat))[v.id]; return tm ? { text: tm.name, team: tm, id: v.id } : { text: '（削除されたチーム）', team: null }; }
  return { text: v.name, team: null };
}
export function eventCard(ev, cat, ctx = {}) {
  const cfg = cat.config;
  const tm = ev.kind === 'tm';
  const mine = tm && ctx.myTeam && ((ev.home && ev.home.id === ctx.myTeam) || (ev.away && ev.away.id === ctx.myTeam));
  const score = tm && ev.hs != null && ev.as != null;
  const row = (v, sc) => { const x = evSide(cat, v, ctx.cache); return h('div', { class: 'mc-row' }, crest(x.team, 28), h('span', { class: 'mc-name' }, x.text, x.id && x.id === ctx.myTeam ? icon('star') : null), h('span', { class: 'mc-score' }, score ? sc : '')); };
  return h('article', { class: `mc mc-ev ${tm ? 'ev-tm' : 'ev-ex'}${mine ? ' is-mine' : ''}`, 'aria-label': `${ev.title} ${evTime(ev)}` },
    h('div', { class: 'mc-meta' },
      h('span', { class: 'mc-court' }, evCourts(cfg, ev)),
      h('span', { class: `flag ${tm ? 'flag-tm' : 'flag-ex'}` }, tm ? 'トレーニングマッチ' : 'エキシビジョン'),
      h('span', null, evTime(ev))),
    tm ? null : h('p', { class: 'ev-title' }, ev.title),
    evGap(ev) ? h('p', { class: 'ev-note muted small' }, evGap(ev)) : null,
    tm ? row(ev.home, ev.hs) : null, tm ? row(ev.away, ev.as) : null,
    ev.note ? h('p', { class: 'mc-tm-note' }, ev.note) : tm ? h('p', { class: 'mc-tm-note' }, '練習試合です。結果は順位に入りません。') : null);
}

export function scheduleView(cat, ctx, filter = () => true) {
  const cfg = cat.config;
  const evFilter = ctx.eventFilter || (() => true);
  const list = [
    ...cat.matches.filter(filter).map((m) => ({ m, abs: absMin(cfg, m), c: m.court })),
    ...(ctx.noEvents ? [] : eventsOf(cat).filter(evFilter).map((ev) => ({ ev, abs: evAbs(ev), c: ev.courts[0] ?? 0 }))),
  ].sort((a, b) => a.abs - b.abs || (a.m ? 0 : 1) - (b.m ? 0 : 1) || a.c - b.c);
  if (!list.length) return h('p', { class: 'empty' }, ctx.emptyText || '表示できる試合がありません');
  const multi = dayTotal(cfg) > 1;
  const out = [];
  let cur = null;
  let prevSession = null;
  let prevDay = -1;
  for (const it of list) {
    if (it.ev) {
      const ev = it.ev;
      if (ev.day !== prevDay) {
        if (multi) out.push(h('h2', { class: 'day-head' }, dayLabel(cat, ev.day, ctx.tournament)));
        prevDay = ev.day; prevSession = null; cur = null;
      }
      if (!cur || cur.t !== ev.start) {
        const listEl = h('div', { class: 'slot-list' });
        const head = h('div', { class: 'slot-head' }, h('span', { class: 't' }, toHHMM(ev.start)));
        cur = { t: ev.start, list: listEl, head, live: false };
        out.push(h('section', { class: 'slot', 'data-t': ev.start, 'data-d': ev.day }, head, listEl));
      }
      cur.list.append(eventCard(ev, cat, ctx));
      continue;
    }
    const m = it.m;
    const d = dayOf(cfg, m.slot);
    if (d !== prevDay) {
      if (multi) out.push(h('h2', { class: 'day-head' }, dayLabel(cat, d, ctx.tournament)));
      prevDay = d;
      prevSession = null;
      cur = null;
    }
    if (prevSession === 'am' && m.session === 'pm') out.push(h('div', { class: 'break' }, '昼休憩'));
    prevSession = m.session;
    if (!cur || cur.t !== m.start_min) {
      const listEl = h('div', { class: 'slot-list' });
      const head = h('div', { class: 'slot-head' }, h('span', { class: 't' }, toHHMM(m.start_min)));
      cur = { t: m.start_min, list: listEl, head, live: false };
      out.push(h('section', { class: 'slot', 'data-t': m.start_min, 'data-d': d }, head, listEl));
    }
    if (!cur.live && statusOf(m, cat, ctx.tournament).key === 'playing') {
      cur.live = true;
      cur.head.append(h('span', { class: 'live-label' }, h('i', { class: 'dot pulse' }), '試合中'));
    }
    cur.list.append(matchCard(m, cat, ctx));
  }
  return h('div', null, out);
}

// リーグ戦の段の試合（試合コードが R で始まる）
export const isRankLeague = (m) => m && m.stage === 'knockout' && /^R\d/.test(m.code || '');

// 組ごとの人数（組分け前は設定から見積もる）
export function groupSizesOf(cat) {
  const sizes = {};
  for (const x of cat.teams) if (x.group_label) sizes[x.group_label] = (sizes[x.group_label] || 0) + 1;
  if (Object.keys(sizes).length) return sizes;
  const G = Math.max(1, cat.config.groups || 1);
  const n = Math.max(cat.teams.length, G * 2);
  return Object.fromEntries(Array.from({ length: G }, (_, i) => [String.fromCharCode(65 + i), Math.floor(n / G) + (i < n % G ? 1 : 0)]));
}

// 決勝の段の一覧（名前・各組の何位から何位まで・形式・チーム数）。サーバーの expandPlan と同じ考え方
export function planBrackets(cat) {
  const plan = cat.config.knockoutPlan || { type: 'top', k: 2 };
  const sizes = groupSizesOf(cat);
  const maxRank = Math.max(...Object.values(sizes));
  const k = Math.max(1, Math.min(maxRank, Number(plan.k) || 2));
  const m = Math.max(1, Math.min(maxRank, Number(plan.m) || k));
  let list;
  if (plan.type === 'all') list = [{ name: '決勝トーナメント', from: 1, to: maxRank }];
  else if (plan.type === 'split') list = [{ name: '上位トーナメント', from: 1, to: k }, { name: '下位トーナメント', from: k + 1, to: maxRank }];
  else if (plan.type === 'split3') list = [{ name: '上位トーナメント', from: 1, to: k }, { name: '中位トーナメント', from: k + 1, to: k + m }, { name: '下位トーナメント', from: k + m + 1, to: maxRank }];
  else if (plan.type === 'byrank') list = Array.from({ length: maxRank }, (_, i) => ({ name: `${i + 1}位トーナメント`, from: i + 1, to: i + 1 }));
  else if (plan.type === 'custom') list = (plan.brackets || []).map((b, i) => ({ name: b.name || `トーナメント${i + 1}`, from: Number(b.from) || 1, to: Number(b.to) || 1, format: b.format }));
  else list = [{ name: '決勝トーナメント', from: 1, to: k }];
  const formats = plan.formats || {};
  return list.map((b, i) => {
    const format = (plan.type === 'custom' ? b.format : formats[i]) === 'league' ? 'league' : 'knockout';
    return { ...b, format, name: format === 'league' && plan.type !== 'custom' ? b.name.replace(/トーナメント$/, 'リーグ') : b.name };
  }).filter((b) => b.from <= Math.min(b.to, maxRank)).map((b) => {
    const to = Math.min(b.to, maxRank);
    let n = 0;
    for (let r = b.from; r <= to; r++) for (const v of Object.values(sizes)) if (v >= r) n++;
    return { ...b, to, n };
  });
}

export function standingsView(cat, ctx) {
  const all = cat.standings || {};
  // 予選の組を先に、リーグ戦の段（下位リーグなど）を後に並べる。ctx.only で一部だけ表示
  const groups = Object.keys(all).filter((g) => !ctx.only || ctx.only.includes(g))
    .sort((a, b) => (all[a].placement ? 1 : 0) - (all[b].placement ? 1 : 0) || (all[a].offset || 0) - (all[b].offset || 0) || a.localeCompare(b));
  if (!groups.length) return h('p', { class: 'empty' }, '順位表はまだありません');
  const tm = teamMap(cat);
  const plan = cat.config.knockoutPlan || { type: 'top', k: cat.config.advance };
  const lk = cat.config.format === 'league_knockout';
  const advance = lk && (plan.type === 'top' || plan.type === 'split' || plan.type === 'split3') ? plan.k : 0;
  const mid = plan.m || plan.k;
  void mid;
  // 予選の後の進み先（段の形式に合わせて「下位リーグへ」などと表示）
  const brs = lk ? planBrackets(cat) : [];
  const rng = (b) => (b.from === b.to ? `${b.from}位` : `${b.from}〜${b.to}位`);
  const note = !lk ? null
    : plan.type === 'top' ? `上位${plan.k}チームが決勝トーナメントへ`
      : plan.type === 'all' ? '全チームが決勝トーナメントへ'
        : plan.type === 'byrank' && !brs.some((b) => b.format === 'league') ? '同じ順位のチームどうしでトーナメント'
          : brs.map((b) => `${rng(b)}は${b.name}`).join('、') + 'へ';
  return h('div', null, groups.map((g) => {
    const st = cat.standings[g];
    if (st.placement) return rankLeagueCard(cat, g, st, ctx, tm);
    const badge = st.complete
      ? (st.needsLottery ? h('span', { class: 'st-badge alert' }, `${manualLabel(cat.config)}待ち`) : h('span', { class: 'st-badge ok' }, '確定'))
      : h('span', { class: 'st-badge' }, '途中経過');
    return h('section', { class: 'st-card' },
      h('div', { class: 'st-head' }, h('h2', null, `${g}組`), badge),
      h('div', { class: 'table-wrap' }, h('table', { class: 'standings' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, '順位')),
          h('th', { scope: 'col', style: { textAlign: 'left' } }, 'チーム'),
          ['試', '勝', '分', '敗', '得', '失', '差', '点'].map((x) => h('th', { scope: 'col', class: x === '得' || x === '失' ? 'opt' : null }, x)))),
        // まだどのチームも試合をしていないときは、順位を「–」にする（全チーム1位に見えないように）
        h('tbody', null, st.rows.map((r) => h('tr', { class: `${r.teamId === ctx.myTeam ? 'mine' : ''} ${r.rank <= advance && st.rows.some((x) => x.p > 0) ? 'advance' : ''}` },
          h('td', { class: 'rank' }, h('span', { class: 'rank-no' }, st.rows.some((x) => x.p > 0) && !r.withdrawn ? r.rank : '–')),
          h('td', { class: 'team' }, h('div', { class: 'st-team' }, crest(tm[r.teamId], 22), h('span', null, tm[r.teamId] ? (tm[r.teamId].short_name || tm[r.teamId].name) : '-'), isWithdrawn(cat, r.teamId) ? wdBadge() : null,
            r.tied && st.complete ? h('span', { class: 'tie-mark' }, `${manualLabel(cat.config)}待ち`) : null,
            r.lottery ? h('span', { class: 'tie-mark' }, manualLabel(cat.config)) : null)),
          h('td', null, r.p), h('td', null, r.w), h('td', null, r.d), h('td', null, r.l),
          h('td', { class: 'opt' }, r.gf), h('td', { class: 'opt' }, r.ga), h('td', null, r.gd > 0 ? `+${r.gd}` : r.gd),
          h('td', { class: 'pts' }, r.pts)))))),
      crossTable(cat, g, st, ctx, tm),
      note ? h('div', { class: 'st-note' }, h('span', null, advance ? h('i') : null, note)) : null);
  }), ctx.noFoot ? null : h('p', { class: 'muted small', style: { margin: '14px 4px 0' } }, (() => {
    const order = (cat.config.tiebreak || []).filter((k) => k !== 'points').map((k) => TIEBREAK_LABEL[k]);
    const manual = (cat.config.tiebreak || []).some((k) => k === 'janken' || k === 'lottery');
    return `勝点が並んだときは ${order.length ? order.join('、') : '本部の決定'} の順で決めます。${manual ? '' : 'それでも決まらないときは本部で決めます。'}`;
  })()));
}

// 対戦表（星取表）：行のチームから見た結果。○勝ち・×負け・△引き分け。まだの試合は開始時刻
function crossTable(cat, g, st, ctx, tm) {
  const order = st.rows.map((r) => r.teamId);
  if (order.length < 2) return null;
  const ms = cat.matches.filter((m) => m.stage === 'league' && m.group_label === g);
  const find = (a, b) => ms.find((m) => (m.home_team_id === a && m.away_team_id === b) || (m.home_team_id === b && m.away_team_id === a));
  const nameOf = (id) => (tm[id] ? tm[id].short_name || tm[id].name : '-');
  const cell = (a, b) => {
    if (a === b) return h('td', { class: 'x-self' }, h('span', { 'aria-hidden': 'true' }, '-'));
    const m = find(a, b);
    if (!m) return h('td', { class: 'x-none' }, '');
    if (m.status !== 'confirmed' || m.home_score == null) return h('td', { class: 'x-wait' }, h('small', null, toHHMM(m.start_min)));
    const mine = m.home_team_id === a ? m.home_score : m.away_score;
    const opp = m.home_team_id === a ? m.away_score : m.home_score;
    const [mk, cls, word] = mine > opp ? ['○', 'win', '勝ち'] : mine < opp ? ['×', 'lose', '負け'] : ['△', 'draw', '引き分け'];
    return h('td', { class: `x-res ${cls}`, title: `${nameOf(a)} ${mine}-${opp} ${nameOf(b)}` },
      h('span', { class: 'x-mk', 'aria-label': word }, mk), h('span', { class: 'x-sc' }, `${mine} - ${opp}`));
  };
  const titleOf = () => `${(ctx.tournament && ctx.tournament.name) || ''}　${cat.name} ${st.placement ? g : `${g}組`} 対戦表`;
  const el = h('details', { class: 'st-cross' },
    h('summary', null, '対戦表（星取表）を見る'),
    h('button', { class: 'btn btn-sm fit-btn', type: 'button', onclick: () => fitView(el, titleOf()) }, '全体を1画面で表示（スクショ用）'),
    order.length > 5 ? h('p', { class: 'x-hint' }, '横にスクロールできます →') : null,
    h('div', { class: 'x-wrap' }, h('table', { class: 'cross' },
      h('thead', null, h('tr', null, h('th', { class: 'x-corner', scope: 'col' }, h('span', { class: 'sr-only' }, 'チーム')),
        order.map((id) => h('th', { scope: 'col', class: id === ctx.myTeam ? 'mine' : null }, crest(tm[id], 22), h('span', { class: 'x-nm' }, nameOf(id)))))),
      h('tbody', null, order.map((a) => h('tr', { class: a === ctx.myTeam ? 'mine' : null },
        h('th', { scope: 'row' }, crest(tm[a], 22), h('span', { class: 'x-nm' }, nameOf(a))),
        order.map((b) => cell(a, b))))))),
    h('p', { class: 'x-legend' }, '○勝ち　×負け　△引き分け（行のチームから見た結果）。時刻は、まだ行っていない試合です。'));
  return el;
}

// リーグ戦の段（下位リーグなど）の順位表
function rankLeagueCard(cat, name, st, ctx, tm) {
  const slots = (st.slots || []).join('・');
  const badge = !st.rows.length ? h('span', { class: 'st-badge' }, '予選の結果待ち')
    : st.complete ? (st.needsLottery ? h('span', { class: 'st-badge alert' }, `${manualLabel(cat.config)}待ち`) : h('span', { class: 'st-badge ok' }, '確定'))
      : h('span', { class: 'st-badge' }, '途中経過');
  if (!st.rows.length) {
    return h('section', { class: 'st-card' }, h('div', { class: 'st-head' }, h('h2', null, name), badge),
      h('p', { class: 'muted small', style: { margin: '0 4px 6px' } }, `${slots} による総当たりです。予選の順位が決まると、参加チームが表示されます。`));
  }
  return h('section', { class: 'st-card' },
    h('div', { class: 'st-head' }, h('h2', null, name), badge),
    h('div', { class: 'table-wrap' }, h('table', { class: 'standings' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, '順位')),
        h('th', { scope: 'col', style: { textAlign: 'left' } }, 'チーム'),
        ['試', '勝', '分', '敗', '得', '失', '差', '点'].map((x) => h('th', { scope: 'col', class: x === '得' || x === '失' ? 'opt' : null }, x)))),
      h('tbody', null, st.rows.map((r) => h('tr', { class: r.teamId === ctx.myTeam ? 'mine' : '' },
        // 全体の順位は順位の数字の下に小さく（横幅を取らない）
        h('td', { class: 'rank' }, h('span', { class: 'rank-no' }, r.withdrawn ? '–' : r.rank), st.complete && !r.tied && !r.withdrawn ? h('span', { class: 'rank-all' }, `全体${(st.offset || 0) + r.rank}位`) : null),
        h('td', { class: 'team' }, h('div', { class: 'st-team' }, crest(tm[r.teamId], 22), h('span', null, tm[r.teamId] ? (tm[r.teamId].short_name || tm[r.teamId].name) : '-'), isWithdrawn(cat, r.teamId) ? wdBadge() : null,
          r.tied && st.complete ? h('span', { class: 'tie-mark' }, `${manualLabel(cat.config)}待ち`) : null,
          r.lottery ? h('span', { class: 'tie-mark' }, manualLabel(cat.config)) : null)),
        h('td', null, r.p), h('td', null, r.w), h('td', null, r.d), h('td', null, r.l),
        h('td', { class: 'opt' }, r.gf), h('td', { class: 'opt' }, r.ga), h('td', null, r.gd > 0 ? `+${r.gd}` : r.gd),
        h('td', { class: 'pts' }, r.pts)))))),
    h('div', { class: 'st-note' }, h('span', null, `${slots} による総当たり。この表の順位が全体の${(st.offset || 0) + 1}位〜${(st.offset || 0) + (st.slots || []).length}位になります`)));
}

// 各トーナメント（上位・中位・下位など）の優勝チーム：それぞれの決勝の勝者
export function bracketChampions(cat) {
  const ko = (cat.matches || []).filter((m) => m.stage === 'knockout' && !isRankLeague(m) && m.place_w);
  const top = {};
  for (const m of ko) { const n = m.group_label || ''; if (top[n] == null || m.place_w < top[n]) top[n] = m.place_w; }
  return Object.entries(top).sort((a, b) => a[1] - b[1]).map(([name, rank]) => {
    const r = (cat.finalRanking || []).find((x) => x.rank === rank);
    return { name: name || 'トーナメント', rank, teamId: r ? r.teamId : null };
  });
}

export function finalRankingView(cat, ctx) {
  if (!cat.finalRanking || !cat.finalRanking.length) return null;
  const tm = teamMap(cat);
  const champs = bracketChampions(cat);
  const champOf = Object.fromEntries(champs.filter((c) => c.teamId).map((c) => [c.rank, c]));
  const multi = champs.length > 1;
  return h('section', null,
    h('div', { class: 'section-title' }, icon('trophy'), h('h2', null, '最終順位')),
    // トーナメントが複数あるときは、それぞれの優勝チームを先にまとめて出す（表彰の確認用）
    multi && champs.some((c) => c.teamId) ? h('div', { class: 'bchamps' }, champs.map((c) => h('div', { class: `bchamp${c.teamId ? '' : ' tbd'}${c.teamId && c.teamId === ctx.myTeam ? ' mine' : ''}` },
      h('span', { class: 'bchamp-ico', 'aria-hidden': 'true' }, icon('trophy')),
      h('span', { class: 'bchamp-name' }, `${c.name} 優勝`),
      c.teamId ? h('span', { class: 'bchamp-team' }, crest(tm[c.teamId], 28), h('strong', null, tm[c.teamId] ? tm[c.teamId].name : '-')) : h('span', { class: 'muted' }, '決勝の結果待ち')))) : null,
    h('div', { class: 'podium' }, cat.finalRanking.map((r) => {
      // 一般公開のページで、クラブのサイトから写真が届いていれば、1〜3位はチームの写真も出す
      const ph = r.rank <= 3 && ctx.photoOf ? ctx.photoOf(tm[r.teamId]) : null;
      return h('div', { class: `p r${r.rank}${r.teamId === ctx.myTeam ? ' mine' : ''}${ph ? ' has-photo' : ''}` },
        ph ? h('img', { class: 'p-photo', src: ph, alt: `${tm[r.teamId] ? tm[r.teamId].name : ''}の写真`, loading: 'lazy' }) : null,
        h('span', { class: 'r' }, r.withdrawn ? '棄権' : `${r.rank}位`), crest(tm[r.teamId], 32), h('strong', null, tm[r.teamId] ? tm[r.teamId].name : '-'),
        multi && champOf[r.rank] ? h('span', { class: 'champ-tag', title: `${champOf[r.rank].name} 優勝` }, icon('trophy'), `${champOf[r.rank].name.replace(/トーナメント$/, '')}優勝`) : null);
    })));
}

export function bracketNames(cat) {
  const ko = cat.matches.filter((m) => m.stage === 'knockout' && !isRankLeague(m));
  const seen = [];
  const top = {};
  for (const m of ko) {
    const n = m.group_label || '';
    if (!seen.includes(n)) seen.push(n);
    top[n] = Math.min(top[n] ?? Infinity, m.place_w ?? m.place_l ?? Infinity);
  }
  return seen.sort((a, b) => top[a] - top[b]);
}

export function bracketView(cat, ctx) {
  const ko = cat.matches.filter((m) => m.stage === 'knockout' && !isRankLeague(m));
  // リーグ戦の段（下位リーグなど）は、トーナメント表の後に順位表として載せる
  const leagues = ctx.only !== undefined || ctx.noLeagues ? [] : Object.keys(cat.standings || {}).filter((g) => cat.standings[g].placement);
  if (!ko.length) {
    if (leagues.length) return h('div', null, ctx.noRanking ? null : finalRankingView(cat, ctx), h('div', { class: 'rank-leagues' }, standingsView(cat, { ...ctx, only: leagues })));
    return h('p', { class: 'empty' }, 'トーナメントはありません');
  }
  const cache = { teams: teamMap(cat), codes: codeMap(cat) };
  // 複数のトーナメント（上位・下位など）は分けて表示する
  const sections = [];
  for (const m of ko) {
    const name = m.group_label || '';
    let sec = sections.find((x) => x.name === name);
    if (!sec) sections.push((sec = { name, list: [] }));
    sec.list.push(m);
  }
  // 上位のトーナメントから順に表示する
  const topRank = (sec) => Math.min(...sec.list.map((m) => m.place_w ?? m.place_l ?? Infinity));
  sections.sort((a, b) => topRank(a) - topRank(b));
  // 掲示用印刷などで、1つのトーナメントだけを描く
  if (ctx.only !== undefined) sections.splice(0, sections.length, ...sections.filter((x) => x.name === ctx.only));
  const strip = (label, name) => (name ? label.split(`${name} `).join('') : label);
  // 1試合分のカード
  const card = (m, sec, isFinal) => {
    // TM（棄権で空いた試合）はスコアを出さず、勝ち上がる側（不戦勝）だけを勝ちとして見せる
    const tmS = tmSide(m, cat);
    const showScore = (m.status === 'confirmed' || (ctx.showProvisional && m.status === 'provisional')) && !tmS;
    const w = tmS ? (m.forfeit ? (tmS === 'home' ? 'away' : 'home') : null) : showScore ? winnerSide(m) : null;
    const line = (side) => {
      const info = sideInfo(m, side, cat, cache);
      const sc = showScore ? (side === 'home' ? m.home_score : m.away_score) : '';
      const pk = showScore && m.home_pk != null ? h('small', null, `(${side === 'home' ? m.home_pk : m.away_pk})`) : null;
      const id = side === 'home' ? m.home_team_id : m.away_team_id;
      return h('div', { class: `bt${w ? (w === side ? ' win' : ' lose') : ''}${info.placeholder ? ' ph' : ''}${id && id === ctx.myTeam ? ' mine' : ''}` },
        crest(info.team, 20), h('span', { class: 'nm' }, info.tm && info.placeholder ? '練習試合の相手' : info.placeholder ? strip(info.text, sec.name) : info.text), h('span', { class: 's' }, sc ?? '', pk));
    };
    return h('div', { class: `node bm${isFinal ? ' final' : ''}` },
      h('div', { class: 'bl' }, h('span', null, strip(m.label, sec.name), tmS ? h('span', { class: 'flag flag-tm', style: 'margin-left:6px' }, 'TM') : null), h('span', null, `${dayTotal(cat.config) > 1 ? `${dayOf(cat.config, m.slot) + 1}日目 ` : ''}${toHHMM(m.start_min)} ${courtName(cat.config, m.court)}`)),
      line('home'), line('away'));
  };

  // 「どの試合の勝者か」をたどって木を作り、線でつないで描く
  const bracketOf = (sec, si) => {
    const byCode = Object.fromEntries(sec.list.map((m) => [m.code, m]));
    const fed = new Set();
    for (const m of sec.list) for (const r of [m.home_ref, m.away_ref]) if (r && r.t === 'win' && byCode[r.m]) fed.add(r.m);
    const roots = sec.list.filter((m) => !fed.has(m.code))
      .sort((a, b) => (a.place_w ?? a.place_l ?? 999) - (b.place_w ?? b.place_l ?? 999));
    const depth = (m) => 1 + Math.max(0, ...[m.home_ref, m.away_ref].filter((r) => r && r.t === 'win' && byCode[r.m]).map((r) => depth(byCode[r.m])));
    const node = (m, isFinal = false) => {
      const kids = [m.home_ref, m.away_ref].filter((r) => r && r.t === 'win' && byCode[r.m]).map((r) => byCode[r.m]);
      return h('div', { class: `tree${m.status === 'confirmed' ? ' done' : ''}` },
        kids.length ? h('div', { class: 'tree-kids' }, kids.map((k) => node(k))) : null,
        card(m, sec, isFinal));
    };
    const [main, ...others] = roots;
    const champ = () => {
      if (!main || main.status !== 'confirmed' || !main.place_w) return null;
      const w = winnerSide(main);
      if (!w) return null;
      const info = sideInfo(main, w, cat, cache);
      return h('div', { class: `champ${info.team && info.team.id === ctx.myTeam ? ' mine' : ''}` }, icon('trophy'), h('span', null, h('small', null, main.place_w === 1 ? '優勝' : `${main.place_w}位`), info.text));
    };
    const title = (r) => strip(r.label, sec.name).replace(/\s\d+$/, '');
    // 移動ボタン用に、図ごとの目印を記録する
    sec.subs = [{ id: `bk-${si}-main`, label: `${title(main)}まで` }, ...others.map((r, j) => ({ id: `bk-${si}-${j}`, label: title(r) }))];
    return h('div', null,
      depth(main) > 2 ? h('p', { class: 'muted small scroll-hint' }, '横にスクロールすると決勝まで見られます') : null,
      h('div', { class: 'tree-scroll bk-target', id: `bk-${si}-main` }, h('div', { class: 'tree-root' }, node(main, true), champ())),
      others.length ? h('div', { class: 'tree-others' }, others.map((r, j) => h('div', { class: 'bk-target', id: `bk-${si}-${j}` },
        h('h3', null, title(r)),
        h('div', { class: 'tree-scroll' }, h('div', { class: 'tree-root' }, node(r)))))) : null);
  };

  const ranking = ctx.only !== undefined || ctx.noRanking ? null : finalRankingView(cat, ctx);
  if (ranking) { ranking.id = 'bk-rank'; ranking.classList.add('bk-target'); }
  const secEls = sections.map((sec, si) => {
    const el = h('section', { class: 'bk-target', id: `bk-${si}` },
      h('div', { class: 'section-title' }, icon(sections.length > 1 ? 'trophy' : 'list'), h('h2', null, sec.name || 'トーナメント表'),
        h('button', { class: 'btn btn-sm fit-btn', type: 'button', onclick: () => fitView(el, `${(ctx.tournament && ctx.tournament.name) || ''}　${cat.name}`) }, '全体を1画面で表示')),
      bracketOf(sec, si));
    return el;
  });
  const items = [
    ranking ? { id: 'bk-rank', label: '最終順位', subs: [] } : null,
    ...sections.map((sec, si) => ({ id: `bk-${si}`, label: sec.name || 'トーナメント表', subs: sec.subs.length > 1 ? sec.subs : [] })),
  ].filter(Boolean);
  // 見出しは順位表のカードにあるので、ここでは付けない
  const leagueEls = leagues.map((g, i) => h('section', { class: 'bk-target rank-league', id: `bk-l${i}` },
    standingsView(cat, { ...ctx, only: [g], noFoot: true })));
  leagues.forEach((g, i) => items.push({ id: `bk-l${i}`, label: g, subs: [] }));
  const needNav = ctx.jumpNav && (items.length > 1 || items.some((x) => x.subs.length));
  return h('div', null, needNav ? bracketNav(items) : null, ranking, secEls, leagueEls);
}

// トーナメント表の上部に固定する移動ボタン（1段目: トーナメント、2段目: その中の順位決定戦）
function bracketNav(items) {
  const st = { sec: items[0].id, sub: null, lockUntil: 0 };
  const nav = h('nav', { class: 'bk-nav', 'aria-label': 'トーナメント内の移動' });
  const jump = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    st.lockUntil = Date.now() + 1200; // 移動中は選択状態を自動で変えない
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const chip = (id, label, on, small) => h('button', { class: `chip-btn${small ? ' sm' : ''}`, type: 'button', 'aria-pressed': String(on), 'data-id': id,
    onclick: () => { const sec = items.find((x) => x.id === id || x.subs.some((s) => s.id === id)); st.sec = sec.id; st.sub = sec.id === id ? null : id; draw(); jump(id); } }, label);
  const draw = () => {
    const cur = items.find((x) => x.id === st.sec) || items[0];
    mountTo(nav,
      h('div', { class: 'chips' }, items.map((x) => chip(x.id, x.label, x.id === cur.id))),
      cur.subs.length ? h('div', { class: 'chips sub' }, cur.subs.map((x) => chip(x.id, x.label, x.id === st.sub, true))) : null);
    // 選択中のボタンが見えるように、ボタンの帯の中だけを横にずらす（ページは動かさない）
    for (const el of nav.querySelectorAll('[aria-pressed="true"]')) {
      const row = el.parentElement;
      const left = el.offsetLeft - row.offsetLeft;
      if (left < row.scrollLeft || left + el.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - 16);
    }
  };
  draw();
  // スクロールに合わせて、いま見ている場所を選択状態にする
  let ticking = false;
  const onScroll = () => {
    if (!document.body.contains(nav)) return window.removeEventListener('scroll', onScroll);
    if (ticking || Date.now() < st.lockUntil) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const line = nav.getBoundingClientRect().bottom + 24;
      let sec = items[0].id;
      let sub = null;
      for (const x of items) {
        const el = document.getElementById(x.id);
        if (el && el.getBoundingClientRect().top <= line) { sec = x.id; sub = null; }
      }
      const cur = items.find((x) => x.id === sec);
      for (const sItem of cur.subs) {
        const el = document.getElementById(sItem.id);
        if (el && el.getBoundingClientRect().top <= line) sub = sItem.id;
      }
      if (sec !== st.sec || sub !== st.sub) { st.sec = sec; st.sub = sub; draw(); }
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return nav;
}

function mountTo(el, ...kids) {
  el.replaceChildren();
  for (const k of kids) if (k) el.append(k);
}

// 長い名前は文字を小さくして1行に収める（半角は0.6文字として数える）。max：1行に入る全角の文字数、base：もとの大きさ(rem)
export function nameFit(txt, max, base, min = 0.72) {
  const w = [...String(txt || '')].reduce((a, ch) => a + (/[ -~]/.test(ch) ? 0.6 : 1), 0);
  return w > max ? { fontSize: `${Math.max(min, (base * max) / w).toFixed(2)}rem` } : null;
}

export function teamsView(cat, ctx, query = '') {
  const q = query.trim();
  const list = cat.teams.filter((t) => !q || t.name.includes(q) || (t.short_name || '').includes(q));
  if (!list.length) return h('p', { class: 'empty' }, q ? `「${q}」に一致するチームはありません` : 'チームはまだ登録されていません');
  const groups = {};
  for (const t of list) (groups[t.group_label || ''] ||= []).push(t);
  const prog = teamProgress(cat);
  return h('div', null, Object.keys(groups).sort().map((g) => h('section', null,
    g ? h('h2', { class: 'group-title' }, `${g}組`) : null,
    h('div', { class: 'team-grid' }, groups[g].map((t) => h('button', { class: `tm${t.id === ctx.myTeam ? ' mine' : ''}${ctx.photoOf && ctx.photoOf(t) ? ' has-photo' : ''}`, type: 'button',
      onclick: () => ctx.onPickTeam && ctx.onPickTeam(t.id), 'aria-label': `${t.name}の試合を見る` },
      ctx.photoOf && ctx.photoOf(t) ? h('img', { class: 'tm-photo', src: ctx.photoOf(t), alt: `${t.name}の写真`, loading: 'lazy' }) : null,
      crest(t, 40), h('strong', { style: nameFit(t.name, 9, 0.92) }, t.name), t.group_label ? h('span', { class: 'tm-g' }, `${t.group_label}組`) : null, isWithdrawn(cat, t.id) ? wdBadge() : null,
      prog[t.id] && prog[t.id].finished ? h('span', { class: 'tm-fin' }, '全試合終了') : null,
      t.id === ctx.myTeam ? h('span', { class: 'star' }, icon('star')) : null))))));
}

// チームごとの試合の進み具合：{ teamId: { done, total, finished } }
// finished＝自分の試合がすべて終わり、これから決まる組み合わせ（○組○位、○○の勝者など）に入る可能性もない
export function teamProgress(cat) {
  const teams = cat.teams || [];
  const matches = cat.matches || [];
  const byCode = {};
  for (const m of matches) if (m.code) byCode[m.code] = m;
  const groupsOfTeams = new Set(teams.map((t) => t.group_label).filter(Boolean));
  // ref の枠に、このチームが入る可能性があるか
  const canReach = (tid, grp, ref, seen = new Set()) => {
    if (!ref) return true; // わからないものは「まだ可能性あり」とする
    if (ref.t === 'grp') {
      if (groupsOfTeams.has(ref.g)) return ref.g === grp;
      // 順位決定のリーグなど：その組の試合に入っているか、入る可能性があるか
      return matches.filter((x) => x.group_label === ref.g).some((x) => inMatch(tid, grp, x, seen));
    }
    if (ref.t === 'win' || ref.t === 'lose') {
      const x = byCode[ref.m];
      if (!x) return true;
      if (x.status === 'confirmed') return false; // 決まっていれば枠にチームが入っている
      return inMatch(tid, grp, x, seen);
    }
    return true;
  };
  const inMatch = (tid, grp, x, seen) => {
    if (seen.has(x.id)) return false;
    seen.add(x.id);
    if (x.home_team_id === tid || x.away_team_id === tid) return true;
    return (!x.home_team_id && canReach(tid, grp, x.home_ref, seen)) || (!x.away_team_id && canReach(tid, grp, x.away_ref, seen));
  };
  const open = matches.filter((m) => m.status !== 'confirmed' && (!m.home_team_id || !m.away_team_id));
  const out = {};
  for (const t of teams) {
    const mine = matches.filter((m) => m.home_team_id === t.id || m.away_team_id === t.id);
    const done = mine.filter((m) => m.status === 'confirmed').length;
    let finished = mine.length > 0 && done === mine.length;
    if (finished) {
      for (const m of open) {
        if ((!m.home_team_id && canReach(t.id, t.group_label, m.home_ref)) || (!m.away_team_id && canReach(t.id, t.group_label, m.away_ref))) { finished = false; break; }
      }
    }
    out[t.id] = { done, total: mine.length, finished };
  }
  return out;
}

// 全試合終了のチーム一覧（本部の画面用）：終わったチームは緑、まだのチームは残りの試合数。{ title, body } を返す
export function finishedTeamsView(cat, withdrawnIds = []) {
  const prog = teamProgress(cat);
  const wd = new Set(withdrawnIds);
  const teams = (cat.teams || []).filter((x) => !wd.has(x.id));
  if (!teams.length || !(cat.matches || []).length) return null;
  const isFin = (x) => prog[x.id] && prog[x.id].finished;
  const fin = teams.filter(isFin);
  const rest = teams.filter((x) => !isFin(x));
  const chip = (x, done) => h('span', { class: `fin-chip${done ? ' done' : ''}` }, done ? '✓ ' : '', x.name,
    !done && prog[x.id] ? h('small', null, prog[x.id].total - prog[x.id].done > 0 ? `あと${prog[x.id].total - prog[x.id].done}試合` : '次の試合待ち') : null);
  return {
    title: `全試合終了のチーム（${fin.length} / ${teams.length}）`,
    body: h('div', null,
      fin.length ? h('div', { class: 'fin-chips' }, fin.map((x) => chip(x, true))) : h('p', { class: 'muted small', style: { margin: 0 } }, 'まだありません'),
      rest.length ? h('details', { class: 'fin-rest', open: fin.length > rest.length }, h('summary', null, `試合が残っているチーム（${rest.length}）`), h('div', { class: 'fin-chips' }, rest.map((x) => chip(x, false))))
        : h('p', { class: 'small', style: { margin: '6px 0 0', fontWeight: 700 } }, 'すべてのチームの試合が終わりました')),
  };
}
