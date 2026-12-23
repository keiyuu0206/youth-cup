// 当日の本部：表彰の確認・閉会の確認（チームごと）・お知らせ（保護者の画面の上）・LINEの定型文
import { api } from './web-api.js';
import { h, mount, modal, confirmDialog, toast, run, copyText, lineShareUrl, resizePhoto, sheet, toHHMM, icon } from './web-ui.js';
import { teamMap, codeMap, sideInfo, courtName, absMin, winnerSide, dayDate, dayOf, matchLengthFor } from './web-views.js';

const placeText = (ps) => ps.map((p) => `${p}位`).join('・');
// 試合の終わる時刻を過ぎたか（大会の情報が無いときは過ぎたものとする）
function isOver(t, cat, m) {
  if (!t) return true;
  const d0 = new Date();
  const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const date = dayDate(cat, dayOf(cat.config, m.slot), t);
  if (!date) return true;
  return date < today || (date === today && d0.getHours() * 60 + d0.getMinutes() >= m.start_min + matchLengthFor(cat.config, m));
}

// ======================================================================
// 表彰の確認：決まった順位と、まだ決まっていない順位（どの試合の結果待ちか）
// ======================================================================
export function awardRows(cat, t = null) {
  const cache = { teams: teamMap(cat), codes: codeMap(cat) };
  const cfg = cat.config || {};
  const tm = cache.teams;
  const fr = cat.finalRanking || [];
  const byRank = {};
  for (const r of fr) (byRank[r.rank] = byRank[r.rank] || []).push(r.teamId);
  const rows = [];
  const covered = new Set();
  for (const m of (cat.matches || []).filter((x) => x.stage === 'knockout' && x.place_w != null)) {
    const places = [m.place_w, m.place_l].filter((x) => x != null);
    places.forEach((p) => covered.add(p));
    const home = sideInfo(m, 'home', cat, cache), away = sideInfo(m, 'away', cat, cache);
    const ready = !home.placeholder && !away.placeholder;
    const done = m.status === 'confirmed';
    let teams = [];
    if (done) {
      const w = winnerSide(m);
      const wt = w === 'home' ? m.home_team_id : w === 'away' ? m.away_team_id : null;
      const lt = w === 'home' ? m.away_team_id : w === 'away' ? m.home_team_id : null;
      teams = [[m.place_w, wt], [m.place_l, lt]].filter(([p, id]) => p != null && id).map(([p, id]) => ({ rank: p, name: (tm[id] || {}).name || '', id }));
    }
    rows.push({
      first: places[0], places, label: m.label, m,
      state: done ? 'done' : !ready ? 'wait' : m.status === 'provisional' ? 'provisional' : isOver(t, cat, m) ? 'pending' : 'upcoming',
      teams, vs: ready ? `${home.text} vs ${away.text}` : `${home.text} vs ${away.text}`,
      when: `${toHHMM(m.start_min)} ${courtName(cfg, m.court)}`, abs: absMin(cfg, m),
    });
  }
  // 試合で決まらない順位（リーグ戦の順位・3位が2チームなど）
  for (const [rank, ids] of Object.entries(byRank)) {
    if (covered.has(Number(rank))) continue;
    rows.push({ first: Number(rank), places: [Number(rank)], state: 'done', teams: ids.map((id) => ({ rank: Number(rank), name: (tm[id] || {}).name || '', id })) });
  }
  return rows.sort((a, b) => a.first - b.first);
}

// どのチームが何位か（決まっていない順位は、どの試合の結果待ちか）
export function teamRankInfo(cat, teamId, t = null) {
  for (const r of awardRows(cat, t)) {
    const hit = r.teams.find((x) => x.id === teamId);
    if (hit) return { rank: hit.rank };
    if (r.m && r.state !== 'done' && (r.m.home_team_id === teamId || r.m.away_team_id === teamId)) return { pending: r };
  }
  return null;
}

export function awardsCard(cat, { onInput, t = null } = {}) {
  const rows = awardRows(cat, t);
  if (!rows.length) return null;
  const decided = rows.filter((r) => r.state === 'done').length;
  const late = rows.filter((r) => r.state === 'pending' || r.state === 'provisional');
  const medal = (rank) => (rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '');
  return h('section', { class: `dash-card award-card${late.length ? ' has-late' : ''}` },
    h('h3', null, `表彰の確認（${decided} / ${rows.length} 決定）`),
    late.length ? h('p', { class: 'award-alert' }, `結果が届いていない順位決定の試合が${late.length}試合あります。表彰の前に確認してください。`) : null,
    h('div', { class: 'award-list' }, rows.map((r) => r.state === 'done'
      ? h('div', { class: 'award-row done' }, r.teams.map((x) => h('div', { class: 'award-t' }, h('span', { class: 'award-rank' }, medal(x.rank), `${x.rank}位`), h('b', null, x.name))))
      : r.state === 'wait' ? h('div', { class: 'award-row wait' }, h('div', { class: 'award-t' }, h('span', { class: 'award-rank' }, placeText(r.places)),
        h('span', { class: 'award-sub' }, `前の試合の結果待ち（${r.when}　${r.label || ''}）`)))
      : h('div', { class: `award-row ${r.state}` },
        h('div', { class: 'award-t' }, h('span', { class: 'award-rank' }, placeText(r.places)), h('b', null, r.vs)),
        h('div', { class: 'award-sub' }, h('span', null, `${r.when}　${r.label || ''}`),
          h('em', null, r.state === 'upcoming' ? 'これから' : r.state === 'provisional' ? '承認待ち' : '結果が未登録'),
          onInput && r.state !== 'upcoming' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => onInput(r.m) }, r.state === 'provisional' ? '確認する' : '結果を入力') : null)))));
}

// ======================================================================
// 閉会の確認：チームをタップすると、順位・参加費・残りの試合・メモを1画面で
// ======================================================================
export function closingView(t, cats, { onInput } = {}) {
  const box = h('div', { class: 'closing' }, h('p', { class: 'muted' }, '読み込んでいます…'));
  const st = { q: '', cat: 'all', data: null };
  const allTeams = () => cats.flatMap((c) => (c.teams || []).map((x) => ({ team: x, cat: c })));
  const withdrawnOf = (c) => new Set((((t.settings || {}).withdrawn || {})[c.id]) || []);
  const info = (x) => {
    const c = x.cat;
    const open = (c.matches || []).filter((m) => m.status !== 'confirmed' && (m.home_team_id === x.team.id || m.away_team_id === x.team.id))
      .sort((a, b) => absMin(c.config, a) - absMin(c.config, b));
    const rk = withdrawnOf(c).has(x.team.id) ? { withdrawn: true } : teamRankInfo(c, x.team.id, t);
    const fee = st.data && st.data.feeUsed ? st.data.fees[x.team.id] || 'unpaid' : null;
    const chk = (st.data && st.data.checks[x.team.id]) || { done: false, memo: '' };
    return { open, rk, fee, chk };
  };
  const draw = () => {
    if (!st.data) return;
    const q = st.q.trim().toLowerCase();
    const list = allTeams().filter((x) => (st.cat === 'all' || x.cat.id === st.cat)
      && (!q || [x.team.name, x.team.short_name, x.team.base_name].filter(Boolean).some((v) => v.toLowerCase().includes(q))));
    const doneN = allTeams().filter((x) => info(x).chk.done).length;
    const search = h('input', { type: 'search', class: 'closing-q', placeholder: 'チーム名の一部で絞り込み（例：中野）', value: st.q,
      oninput: (e) => { st.q = e.target.value; const pos = e.target.selectionStart; draw(); const el = box.querySelector('.closing-q'); el.focus(); el.setSelectionRange(pos, pos); } });
    mount(box,
      h('div', { class: 'closing-head' },
        h('p', { class: 'muted small', style: { margin: 0 } }, 'チームをタップすると、順位・参加費・残りの試合を確認できます。確認が終わったチームは「確認済み」にしておくと、一覧で分かります。'),
        h('div', { class: 'closing-sum' }, h('b', null, `${doneN} / ${allTeams().length}`), ' チーム確認済み')),
      search,
      cats.length > 1 ? h('div', { class: 'chips' }, [['all', 'すべて'], ...cats.map((c) => [c.id, c.name])].map(([k, l]) =>
        h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(st.cat === k), onclick: () => { st.cat = k; draw(); } }, l))) : null,
      list.length ? h('div', { class: 'closing-grid' }, list.map((x) => {
        const v = info(x);
        const flags = [
          v.rk && v.rk.rank ? h('span', { class: `cl-f rank${v.rk.rank <= 3 ? ' top' : ''}` }, `${v.rk.rank}位`) : null,
          v.rk && v.rk.pending ? h('span', { class: 'cl-f warn' }, '順位 未確定') : null,
          v.rk && v.rk.withdrawn ? h('span', { class: 'cl-f' }, '棄権') : null,
          v.open.length && !(v.rk && v.rk.pending) ? h('span', { class: 'cl-f warn' }, `未確定 ${v.open.length}試合`) : null,
          !v.open.length && !(v.rk && (v.rk.rank || v.rk.withdrawn)) ? h('span', { class: 'cl-f' }, '全試合終了') : null,
          v.fee === 'unpaid' ? h('span', { class: 'cl-f warn' }, '参加費 未収') : null,
          v.chk.memo ? h('span', { class: 'cl-f' }, 'メモ') : null,
        ].filter(Boolean);
        return h('button', { class: `closing-team${v.chk.done ? ' done' : ''}`, type: 'button', onclick: () => openTeam(x) },
          h('span', { class: 'cl-name' }, v.chk.done ? '✓ ' : '', x.team.name),
          cats.length > 1 ? h('span', { class: 'cl-cat' }, x.cat.name) : null,
          flags.length ? h('span', { class: 'cl-flags' }, flags) : null);
      })) : h('p', { class: 'empty' }, '見つかりません'));
  };
  const openTeam = (x) => {
    const v = info(x);
    const c = x.cat, cfg = c.config;
    const cache = { teams: teamMap(c), codes: codeMap(c) };
    const memo = h('textarea', { rows: 2, placeholder: '例：駐車券を回収済み、トロフィーは代表の方へ', maxlength: 200 }, v.chk.memo);
    const save = async (done) => {
      const r = await run(() => api('PATCH', `/api/admin/tournaments/${t.id}/closing/${x.team.id}`, { done, memo: memo.value }), done ? '確認済みにしました' : '保存しました');
      if (r) { st.data.checks[x.team.id] = { ...(st.data.checks[x.team.id] || {}), done, memo: memo.value }; draw(); }
      return !!r;
    };
    const FEE = { unpaid: ['未収', 'warn'], paid: ['受領済み', 'ok'], waived: ['免除', 'ok'] };
    const rankLine = v.rk && v.rk.rank ? h('div', { class: 'cl-big ok' }, h('small', null, '最終順位'), h('b', null, `${v.rk.rank}位`))
      : v.rk && v.rk.withdrawn ? h('div', { class: 'cl-big' }, h('small', null, '最終順位'), h('b', null, '棄権'))
        : v.rk && v.rk.pending ? h('div', { class: 'cl-big warn' }, h('small', null, '最終順位'), h('b', null, `${placeText(v.rk.pending.places)}が未確定`),
          h('span', null, `${v.rk.pending.when}　${v.rk.pending.vs}　の結果が${v.rk.pending.state === 'provisional' ? '承認待ち' : v.rk.pending.state === 'upcoming' ? 'まだです（これからの試合）' : v.rk.pending.state === 'wait' ? 'まだです（前の試合の結果待ち）' : '未登録'}です`))
          : h('div', { class: 'cl-big' }, h('small', null, '最終順位'), h('b', null, v.open.length ? 'まだ決まっていません' : '—'));
    sheet({ title: x.team.name, content: (close) => h('div', { class: 'stack cl-sheet' },
      h('p', { class: 'muted small', style: { margin: 0 } }, c.name),
      rankLine,
      v.fee ? h('div', { class: `cl-big ${FEE[v.fee][1]}` }, h('small', null, '参加費'), h('b', null, FEE[v.fee][0])) : null,
      h('div', { class: `cl-big ${v.open.length ? 'warn' : 'ok'}` }, h('small', null, '試合'), h('b', null, v.open.length ? `結果が確定していない試合 ${v.open.length}` : 'すべて確定'),
        v.open.length ? h('div', { class: 'cl-open' }, v.open.map((m) => h('div', { class: 'cl-m' },
          h('span', null, `${toHHMM(m.start_min)} ${courtName(cfg, m.court)}　${sideInfo(m, 'home', c, cache).text} vs ${sideInfo(m, 'away', c, cache).text}`),
          m.status === 'provisional' ? h('em', null, '承認待ち') : null,
          onInput ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { close(); onInput(m, c); } }, '結果を入力') : null))) : null),
      h('label', { class: 'field' }, h('span', null, 'メモ（本部だけが見られます）'), memo),
      h('div', { class: 'row', style: { gap: '8px' } },
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (await save(v.chk.done)) close(); } }, 'メモを保存'),
        v.chk.done ? h('button', { class: 'btn', type: 'button', onclick: async () => { if (await save(false)) close(); } }, '確認済みを外す')
          : h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { if (await save(true)) close(); } }, '✓ 確認済みにする'))) });
  };
  api('GET', `/api/admin/tournaments/${t.id}/closing`).then((d) => { st.data = d; draw(); })
    .catch((e) => mount(box, h('p', { class: 'notice error' }, e.message)));
  return box;
}

// ======================================================================
// お知らせ（保護者・コーチの画面のいちばん上）の登録・編集
// ======================================================================
export function noticesPanel(t, notices, reload, { pickTemplate } = {}) {
  const list = notices || [];
  return h('div', { class: 'notices-admin' },
    h('p', { class: 'muted small', style: { marginTop: 0 } }, '登録したお知らせは、保護者・コーチの画面のいちばん上に出ます（例：駐車場は6台まで、会場内は禁煙、路上駐車はおやめください）。会場の案内図・コート番号の画像も付けられます。'),
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => editNotice(t, null, reload) }, '＋ お知らせを追加'),
      pickTemplate ? h('button', { class: 'btn', type: 'button', onclick: () => pickTemplate((body) => editNotice(t, { text: body }, reload, true)) }, '要項・定型文から作る') : null),
    list.length ? h('div', { class: 'notice-items' }, list.map((n, i) => h('article', { class: `notice-item${n.status === 'off' ? ' off' : ''}` },
      n.img ? h('img', { src: n.img, alt: '', loading: 'lazy' }) : null,
      h('div', { class: 'notice-item-b' },
        h('p', null, n.text),
        n.status === 'off' ? h('small', { class: 'muted' }, '非表示中') : null,
        h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => editNotice(t, n, reload) }, '直す'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
            if (await run(() => api('PATCH', `/api/admin/notices/${n.id}`, { status: n.status === 'off' ? 'on' : 'off' }), n.status === 'off' ? '表示しました' : '非表示にしました')) reload();
          } }, n.status === 'off' ? '表示する' : '非表示にする'),
          i > 0 ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: '上へ', onclick: async () => {
            const order = list.slice(); [order[i - 1], order[i]] = [order[i], order[i - 1]];
            if (await run(() => Promise.all(order.map((x, j) => api('PATCH', `/api/admin/notices/${x.id}`, { sort: j }))))) reload();
          } }, '↑ 上へ') : null,
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
            if (!(await confirmDialog('お知らせを削除します', `「${n.text.slice(0, 40)}」を削除します。`, '削除する', true))) return;
            if (await run(() => api('DELETE', `/api/admin/notices/${n.id}`), '削除しました')) reload();
          } }, '削除')))))) : h('p', { class: 'muted small' }, 'まだお知らせはありません。'));
}

function editNotice(t, n, reload, isNew = false) {
  const f = { text: (n && n.text) || '', image: undefined, preview: (n && n.img) || null };
  const body = h('div');
  const draw = () => mount(body, h('div', { class: 'stack' },
    h('label', { class: 'field' }, h('span', null, 'お知らせの内容'),
      h('textarea', { rows: 5, maxlength: 600, placeholder: '例：駐車場は1チーム6台までです。路上駐車はおやめください。会場内は禁煙です。', oninput: (e) => { f.text = e.target.value; } }, f.text)),
    h('label', { class: 'field' }, h('span', null, '画像（任意：会場の案内図・コート番号の図など）'),
      h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
        const file = e.target.files && e.target.files[0]; if (!file) return;
        const v = await run(() => resizePhoto(file)); if (v) { f.image = v; f.preview = v; draw(); }
      } })),
    f.preview ? h('div', null, h('img', { src: f.preview, alt: '', style: { maxWidth: '100%', borderRadius: '10px' } }),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.image = null; f.preview = null; draw(); } }, '画像を外す')) : null));
  draw();
  modal({ title: n && !isNew ? 'お知らせを直す' : 'お知らせを追加', content: body,
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
      if (!f.text.trim()) { toast('内容を入力してください', true); return true; }
      const payload = { text: f.text.trim(), ...(f.image !== undefined ? { image: f.image } : {}) };
      const ok = n && !isNew ? await run(() => api('PATCH', `/api/admin/notices/${n.id}`, payload), '保存しました')
        : await run(() => api('POST', `/api/admin/tournaments/${t.id}/notices`, payload), 'お知らせを追加しました');
      if (ok) reload();
      return ok ? undefined : true;
    } }] });
}

// ======================================================================
// LINEの定型文：この大会の要項から作る文（会場でのお願い・結果の報告・レギュレーション）と、自分で登録した定型文
// ======================================================================
export function fillTemplate(text, t) {
  const url = t.slug ? `${location.origin}/t/${t.slug}` : '';
  const date = t.date ? (() => { const d = new Date(`${t.date}T00:00:00`); return `${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`; })() : '';
  return String(text).replaceAll('{大会名}', t.name || '').replaceAll('{日付}', date).replaceAll('{会場}', t.venue || '').replaceAll('{URL}', url);
}

const plain = (v) => String(v || '').replace(/\*\*(.+?)\*\*/gs, '$1').replace(/\n{3,}/g, '\n\n').trim();
const VENUE_RE = /注意|連絡|お願い|施設|駐車|会場|禁止|マナー|ゴミ|喫煙|応援|観戦|持ち物|集合|受付/;
const RULE_RE = /規則|ルール|競技|試合|日程|順位|審判|レギュレーション|交代|ユニフォーム|ボール|表彰/;

// 大会要項から、LINEで送る文を作る（要項が無いときは、自動で作れる部分だけ）
export async function outlineMessages(t, cats, outline) {
  const { autoSection, defaultOutline } = await import('./web-outline.js');
  const o = outline || { ...defaultOutline(t), sections: defaultOutline(t).sections.filter((x) => x.auto).map((x) => ({ ...x, body: '' })) };
  const secs = (o.sections || []).map((x) => ({ title: plain(x.title), imgs: (x.images || []).length,
    text: plain([x.auto ? autoSection(x.auto, t, cats || []) : '', x.body || ''].filter((v) => String(v).trim()).join('\n')) })).filter((x) => x.title && x.text);
  const url = t.slug ? `${location.origin}/t/${t.slug}` : '';
  const block = (list) => list.map((x) => `■${x.title}\n${x.text}`).join('\n\n');
  const venueSecs = secs.filter((x) => VENUE_RE.test(x.title));
  const ruleSecs = secs.filter((x) => !venueSecs.includes(x) && RULE_RE.test(x.title));
  const notices = (t.notices || []).filter((n) => n.status !== 'off').map((n) => `・${n.text.replace(/\n+/g, ' ')}`);
  const pk = t.parking || (t.settings || {}).parking;
  const parking = pk && (pk.enabled !== false) && (pk.place || pk.note) ? `■駐車場\n${[pk.place, pk.note].filter(Boolean).join('\n')}` : '';
  const hasImg = venueSecs.some((x) => x.imgs);
  let tr = null;
  try { tr = await api('GET', `/api/admin/tournaments/${t.id}/team-report`); } catch { /* 使えないときは出さない */ }
  const venueBody = [block(venueSecs), parking, notices.length ? `■お知らせ\n${notices.join('\n')}` : ''].filter(Boolean).join('\n\n');
  return [
    { key: 'venue', name: '会場でのお願い', empty: !venueBody, noticeText: [block(venueSecs), parking].filter(Boolean).join('\n\n'),
      hint: '大会要項の「注意・連絡事項」「施設案内」などの見出し、駐車券の設定、お知らせから作ります。',
      text: [`【${t.name}】会場でのお願い`, venueBody || '（大会要項に「注意・連絡事項」などを書くと、ここに入ります）',
        hasImg ? '会場の案内図は、大会要項でご覧いただけます。' : '', url ? `大会要項・日程・結果はこちら\n${url}` : ''].filter(Boolean).join('\n\n') },
    { key: 'report', name: '結果の報告方法', empty: false,
      hint: tr && tr.on ? '審判用リンク（LINEで結果を報告）を入れています。' : '審判用リンクを使うと、そのリンクも入ります（運営 →「審判用リンク」）。',
      text: [`【${t.name}】結果の報告のお願い`,
        tr && tr.on && tr.url ? `試合が終わったら、審判を担当したチームが、こちらから結果を報告してください（LINEで開けます）。\n${tr.url}` : '試合が終わったら、審判を担当したチームが、すぐに本部へ結果を報告してください。',
        '報告が届かないと、次の試合の組み合わせや順位・表彰が決まりません。連戦のチームは、次の試合の前に報告をお願いします。',
        url ? `日程・結果・順位はこちら\n${url}` : ''].filter(Boolean).join('\n\n') },
    { key: 'rules', name: 'レギュレーション', empty: !ruleSecs.length,
      hint: '大会要項の「競技規則」「競技日程」「順位決定方法」「審判」などの見出しから作ります。',
      text: [`【${t.name}】レギュレーション`, ruleSecs.length ? block(ruleSecs) : '（大会要項に「競技規則」などを書くと、ここに入ります）',
        url ? `大会要項はこちら\n${url}` : ''].filter(Boolean).join('\n\n') },
  ];
}

export async function openTemplates(t, { cats = [], outline = null, onNotice, readOnly = false } = {}) {
  let tpls = [], gen = [];
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, '読み込んでいます…'));
  const load = async () => {
    [gen, tpls] = await Promise.all([outlineMessages(t, cats, outline), api('GET', '/api/admin/msg-templates').then((d) => d.templates || []).catch(() => [])]);
    draw();
  };
  const actions = (getText, extra = []) => h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
    h('button', { class: 'btn btn-sm btn-line', type: 'button', onclick: () => window.open(lineShareUrl(getText()), '_blank', 'noopener') }, 'LINEで送る'),
    h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { await copyText(getText()); toast('コピーしました'); } }, 'コピー'),
    onNotice ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { dlg.close(); onNotice(getText()); } }, 'お知らせにする') : null,
    ...extra);
  const draw = () => mount(body,
    h('h3', { class: 'tpl-sec' }, 'この大会の要項から作った文'),
    h('p', { class: 'muted small', style: { margin: 0 } }, '大会要項・駐車券・お知らせの内容から自動で作っています。送る前に、文はそのまま直せます。要項を直すと、ここにも反映されます。'),
    h('div', { class: 'tpl-list' }, gen.map((g) => {
      const ta = h('textarea', { class: 'tpl-edit', rows: 8 }, g.text);
      return h('article', { class: `tpl-item${g.empty ? ' empty' : ''}` },
        h('div', { class: 'tpl-h' }, h('b', null, g.name), g.empty ? h('span', { class: 'tag' }, '要項に書かれていません') : null),
        h('p', { class: 'muted small', style: { margin: 0 } }, g.hint),
        ta,
        actions(() => ta.value, readOnly ? [] : [h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          if (await run(() => api('POST', '/api/admin/msg-templates', { name: g.name, body: ta.value }), '定型文として保存しました（ほかの大会でも使えます）')) load();
        } }, '定型文として保存')]));
    })),
    h('h3', { class: 'tpl-sec' }, '登録した定型文'),
    h('p', { class: 'muted small', style: { margin: 0 } }, '大会をまたいで使う文です。文の中の {大会名} {日付} {会場} {URL}（保護者用のページ）は、送るときに今の大会の内容に置き換わります。'),
    tpls.length ? h('div', { class: 'tpl-list' }, tpls.map((x) => {
      const text = fillTemplate(x.body, t);
      return h('article', { class: 'tpl-item' },
        h('div', { class: 'tpl-h' }, h('b', null, x.name)),
        h('pre', { class: 'tpl-body' }, text),
        actions(() => text, readOnly ? [] : [
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => edit(x) }, '直す'),
          h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
            if (!(await confirmDialog('定型文を削除します', `「${x.name}」を削除します。`, '削除する', true))) return;
            if (await run(() => api('DELETE', `/api/admin/msg-templates/${x.id}`), '削除しました')) load();
          } }, '削除')]));
    })) : h('p', { class: 'muted small', style: { margin: 0 } }, 'まだありません。'),
    readOnly ? null : h('div', null, h('button', { class: 'btn', type: 'button', onclick: () => edit(null) }, '＋ 定型文を追加')));
  const edit = (x) => {
    const f = { name: x ? x.name : '', body: x ? x.body : '' };
    modal({ title: x ? '定型文を直す' : '定型文を追加', content: h('div', { class: 'stack' },
      h('label', { class: 'field' }, h('span', null, '名前'), h('input', { type: 'text', maxlength: 40, value: f.name, placeholder: '例：前日の連絡', oninput: (e) => { f.name = e.target.value; } })),
      h('label', { class: 'field' }, h('span', null, '本文'), h('textarea', { rows: 10, maxlength: 2000, oninput: (e) => { f.body = e.target.value; } }, f.body)),
      h('p', { class: 'muted small', style: { margin: 0 } }, '差し込み：{大会名} {日付} {会場} {URL}')),
    actions: [{ label: 'キャンセル', kind: 'btn-ghost' }, { label: '保存', kind: 'btn-primary', onClick: async () => {
      if (!f.name.trim() || !f.body.trim()) { toast('名前と本文を入力してください', true); return true; }
      const ok = await run(() => (x ? api('PATCH', `/api/admin/msg-templates/${x.id}`, f) : api('POST', '/api/admin/msg-templates', f)), '保存しました');
      if (ok) load();
      return ok ? undefined : true;
    } }] });
  };
  const dlg = modal({ title: 'LINEで送る文', content: body, actions: [{ label: '閉じる', kind: 'btn-ghost' }] });
  dlg.box.classList.add('modal-wide');
  load().catch((e) => mount(body, h('p', { class: 'notice error' }, e.message)));
}

// 文を1つ選ぶ（お知らせにするとき）：要項から作った「会場でのお願い」と、登録した定型文
export async function pickTemplate(t, cb, { cats = [], outline = null } = {}) {
  let gen = [], tpls = [];
  try {
    [gen, tpls] = await Promise.all([outlineMessages(t, cats, outline), api('GET', '/api/admin/msg-templates').then((d) => d.templates || []).catch(() => [])]);
  } catch (e) { return toast(e.message, true); }
  const list = [...gen.filter((g) => g.key === 'venue' && g.noticeText).map((g) => ({ name: `${g.name}（大会要項から）`, text: g.noticeText })), ...tpls.map((x) => ({ name: x.name, text: fillTemplate(x.body, t) }))];
  if (!list.length) return toast('使える文がありません。大会要項に「注意・連絡事項」を書くか、定型文を登録してください', true);
  const dlg = modal({ title: '文を選ぶ', content: h('div', { class: 'stack' }, list.map((x) =>
    h('button', { class: 'btn btn-block', type: 'button', style: { justifyContent: 'flex-start' }, onclick: () => { dlg.close(); cb(x.text); } }, x.name))),
  actions: [{ label: 'キャンセル', kind: 'btn-ghost' }] });
}

// ======================================================================
// 保護者・コーチの画面：お知らせ（いちばん上）
// ======================================================================
export function noticeBox(t, { compact = false } = {}) {
  const list = (t.notices || []).filter((n) => n.status !== 'off');
  if (!list.length) return null;
  const open = () => sheet({ title: 'お知らせ', content: h('div', { class: 'nb-full' }, list.map((n) => h('article', { class: 'nb-item' },
    h('p', null, n.text), n.img ? h('img', { src: n.img, alt: '', loading: 'lazy' }) : null))) });
  if (compact) return h('button', { class: 'mini-bar is-notice', type: 'button', onclick: open }, icon('bell'), `お知らせ ${list.length}件`, icon('chevron', 'mini-go'));
  return h('section', { class: 'nb' },
    h('div', { class: 'nb-h' }, h('span', { class: 'nb-label' }, icon('bell'), 'お知らせ'), h('button', { class: 'nb-more', type: 'button', onclick: open }, list.some((n) => n.img) ? '全文と画像を見る' : '全文を見る')),
    h('ul', { class: 'nb-list', onclick: open }, list.slice(0, 4).map((n) => h('li', null, n.text.split('\n')[0]))),
    list.length > 4 ? h('p', { class: 'nb-rest', onclick: open }, `ほか${list.length - 4}件`) : null);
}
