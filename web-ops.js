// 当日の運営の操作（管理画面とスマートフォンの運営画面で共通）
//  時間の調整・元に戻す／棄権・キャンセル／トレーニングマッチ（TM）の相手
import { api } from './web-api.js';
import { h, mount, modal, confirmDialog, toast, run, toHHMM, fromHHMM, copyText, lineShareUrl } from './web-ui.js';
import { teamMap, codeMap, sideInfo, courtName, dayOf, dayTotal, dayLabel } from './web-views.js';

export function warningsList(ws) {
  if (!ws || !ws.length) return null;
  return h('div', { class: 'stack', style: { marginBottom: '10px' } }, ws.map((w) => h('p', { class: `notice${w.level === 'error' ? ' error' : ''}`, style: { margin: 0 } }, w.text)));
}

export async function openRetime(t, cat, reload) {
  const cfg = cat.config;
  const days = dayTotal(cfg);
  const unplayed = (d) => cat.matches.filter((m) => dayOf(cfg, m.slot) === d && m.status === 'none');
  const timesOf = (d) => [...new Set(unplayed(d).map((m) => m.start_min))].sort((a, b) => a - b);
  let dayNow = Array.from({ length: days }, (_, d) => d).find((d) => unplayed(d).length) ?? 0;
  const f = {
    op: 'shift', day: dayNow, from: timesOf(dayNow)[0] ?? 0, minutes: 15, start: timesOf(dayNow)[0] ?? 0,
    periods: cfg.periods, halfMinutes: cfg.halfMinutes, halftimeMinutes: cfg.halftimeMinutes, intervalMinutes: cfg.intervalMinutes, saveConfig: true, ids: new Set(),
  };
  const hist = ((await run(() => api('GET', `/api/admin/categories/${cat.id}/retime/history`))) || { history: [] }).history;
  const content = h('div');
  const dlg = modal({ title: `時間の調整（${cat.name}）`, content });
  const OPS = [
    ['shift', 'まとめてずらす（全コート）', '雨で中断・再開、全体の繰り上げ・繰り下げ、2日目の開始時刻の変更など'],
    ['repack', '試合時間を変えて組み直す', '途中から「15分ハーフ → 12分ハーフ」にするなど。以降の時刻を詰め直します'],
    ['picked', '選んだ試合だけずらす', '遅れているコートの試合だけなど、試合を選んで時刻をずらします（ほかの試合はそのまま）'],
    ['moveday', '終わらなかった試合を翌日に移す', '指定した時刻以降のまだ行っていない試合を、翌日の最初に入れます（翌日の試合は後ろにずれます）'],
  ];
  const num = (k, label, min, max) => h('label', { class: 'field' }, h('span', null, label),
    h('input', { type: 'number', min, max, value: f[k], oninput: (e) => { f[k] = Number(e.target.value); } }));
  const form = () => {
    const times = timesOf(f.day);
    mount(content,
      hist.length ? h('div', { class: 'notice', style: { marginTop: 0 } }, h('div', null, h('b', null, '直前の調整：'), hist[0].label),
        h('button', { class: 'btn btn-sm', type: 'button', style: { marginTop: '6px' }, onclick: undo }, '直前の調整を元に戻す')) : null,
      h('div', { class: 'retime-ops' }, OPS.map(([k, l, d]) => (k === 'moveday' && days < 2) ? null : h('label', { class: `choice${f.op === k ? ' on' : ''}` },
        h('input', { type: 'radio', name: 'retime-op', checked: f.op === k, onchange: () => { f.op = k; form(); } }), h('strong', null, l), h('span', null, d)))),
      h('div', { class: 'grid-form', style: { marginTop: '10px' } },
        days > 1 ? h('label', { class: 'field' }, h('span', null, '日'), h('select', { onchange: (e) => { f.day = Number(e.target.value); f.from = timesOf(f.day)[0] ?? 0; f.start = f.from; form(); } },
          Array.from({ length: days }, (_, d) => h('option', { value: d, selected: f.day === d }, dayLabel(cat, d, t, true))))) : null,
        f.op === 'picked' ? null : h('label', { class: 'field' }, h('span', null, '対象（この時刻以降のまだ行っていない試合）'),
          times.length ? h('select', { onchange: (e) => { f.from = Number(e.target.value); f.start = f.from; form(); } },
            times.map((v) => h('option', { value: v, selected: f.from === v }, `${toHHMM(v)} 以降（${unplayed(f.day).filter((m) => m.start_min >= v).length}試合）`)))
            : h('span', { class: 'muted small' }, 'この日はまだ行っていない試合がありません')),
        f.op === 'shift' || f.op === 'picked' ? h('label', { class: 'field' }, h('span', null, 'ずらす時間（分・マイナスで前倒し）'),
          h('input', { type: 'number', min: -600, max: 600, step: 5, value: f.minutes, oninput: (e) => { f.minutes = Number(e.target.value); } })) : null,
        f.op === 'repack' ? [
          h('label', { class: 'field' }, h('span', null, '最初の試合の開始'), h('input', { type: 'time', value: toHHMM(f.start), oninput: (e) => { if (e.target.value) f.start = fromHHMM(e.target.value); } })),
          h('label', { class: 'field' }, h('span', null, '試合の形'), h('select', { onchange: (e) => { f.periods = Number(e.target.value); form(); } },
            [[2, '前後半'], [1, 'ハーフなし'], [3, '3ピリオド']].map(([v, l]) => h('option', { value: v, selected: f.periods === v }, l)))),
          num('halfMinutes', f.periods === 2 ? '前後半（各・分）' : f.periods === 3 ? '1ピリオド（分）' : '試合時間（分）', 1, 60),
          f.periods > 1 ? num('halftimeMinutes', f.periods === 2 ? 'ハーフタイム（分）' : 'ピリオド間（分）', 0, 30) : null,
          num('intervalMinutes', '試合間隔（分）', 0, 120),
          h('label', { class: 'check', style: { gridColumn: '1 / -1' } }, h('input', { type: 'checkbox', checked: f.saveConfig, onchange: (e) => { f.saveConfig = e.target.checked; } }),
            'この試合時間を設定にも反映する（パンフレットや要項の「試合時間」の表示に使われます）')] : null),
      f.op === 'picked' ? pickList() : null,
      h('p', { class: 'muted small' }, '結果が入った試合は動きません。反映する前に、変更される試合と注意点を確認できます。反映した後も「直前の調整を元に戻す」で戻せます。'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'キャンセル'),
        h('button', { class: 'btn btn-primary', type: 'button', disabled: !times.length || (f.op === 'picked' && !f.ids.size), onclick: preview }, f.op === 'picked' ? `確認する（${f.ids.size}試合）` : '確認する')));
  };
  // 選んだ試合だけずらす：その日のまだ行っていない試合を、時刻ごと・コートの順に並べて選ぶ
  const pickList = () => {
    const names = { teams: teamMap(cat), codes: codeMap(cat) };
    const list = unplayed(f.day).sort((a, b) => a.start_min - b.start_min || a.court - b.court);
    const courts = [...new Set(list.map((m) => m.court))].sort((a, b) => a - b);
    const toggle = (ids, on) => {
      for (const id of ids) { if (on) f.ids.add(id); else f.ids.delete(id); }
      const y = content.querySelector('.pick-list')?.scrollTop || 0; // 選び直しても一覧の位置はそのまま
      form();
      const el = content.querySelector('.pick-list'); if (el) el.scrollTop = y;
    };
    return h('div', { class: 'pick-wrap' },
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } },
        h('span', { class: 'small', style: { fontWeight: 700 } }, 'コートでまとめて選ぶ：'),
        courts.map((c) => {
          const ids = list.filter((m) => m.court === c).map((m) => m.id);
          const all = ids.every((id) => f.ids.has(id));
          return h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(all), onclick: () => toggle(ids, !all) }, courtName(cfg, c));
        }),
        f.ids.size ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { f.ids.clear(); form(); } }, '選択を解除') : null),
      h('div', { class: 'pick-list' }, list.map((m) => h('label', { class: `check pick-row${f.ids.has(m.id) ? ' on' : ''}` },
        h('input', { type: 'checkbox', checked: f.ids.has(m.id), onchange: (e) => toggle([m.id], e.target.checked) }),
        h('b', null, toHHMM(m.start_min)), h('span', { class: 'pick-court' }, courtName(cfg, m.court)),
        h('span', { class: 'pick-teams' }, `${sideInfo(m, 'home', cat, names).text} - ${sideInfo(m, 'away', cat, names).text}`)))));
  };
  const payload = () => ({ op: f.op, ids: [...f.ids], day: f.day, from: f.from, minutes: f.minutes, start: f.start, periods: f.periods, halfMinutes: f.halfMinutes,
    halftimeMinutes: f.halftimeMinutes, intervalMinutes: f.intervalMinutes, saveConfig: f.saveConfig });
  const preview = async () => {
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/retime`, { ...payload(), dryRun: true }));
    if (!r) return;
    const dl = (d) => (days > 1 ? `${d + 1}日目 ` : '');
    mount(content,
      h('p', { style: { marginTop: 0 } }, h('b', null, r.label)),
      h('p', null, `${r.changes.length}試合の時刻が変わります。`),
      h('div', { class: 'retime-list' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', null, '変更前'), h('th', null, '変更後'), h('th', null, 'コート'), h('th', null, '試合'))),
        h('tbody', null, r.changes.slice(0, 60).map((x) => h('tr', null,
          h('td', null, `${dl(x.beforeDay)}${toHHMM(x.before)}`), h('td', null, h('b', null, `${dl(x.afterDay)}${toHHMM(x.after)}`)),
          h('td', null, courtName(cfg, x.court)), h('td', null, x.home || x.away ? `${x.home || '未定'} - ${x.away || '未定'}` : x.label)))))),
      r.changes.length > 60 ? h('p', { class: 'muted small' }, `ほか${r.changes.length - 60}試合`) : null,
      warningsList(r.warnings),
      h('div', { class: 'actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: form }, '戻る'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: apply }, 'この内容で反映')));
  };
  const apply = async () => {
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/retime`, payload()), '時刻を変更しました');
    if (!r) return;
    dlg.close(); await reload();
  };
  async function undo() {
    if (!(await confirmDialog('直前の調整を元に戻します', `「${hist[0].label}」の前の状態に戻します。結果はそのまま残ります。`, '元に戻す'))) return;
    if (await run(() => api('POST', `/api/admin/categories/${cat.id}/retime/undo`), '元に戻しました')) { dlg.close(); await reload(); }
  }
  form();
}

// ===== トレーニングマッチ（TM）の相手を登録する：大会のチームから選ぶか、名前を入れる =====
export function openTmOpponent(categories, cat, m, realName, current, reload) {
  const inp = h('input', { type: 'text', value: current || '', placeholder: '例：〇〇FC', maxlength: 60 });
  const others = categories.flatMap((c) => c.teams.map((x) => x.name)).filter((n, i, a) => n !== realName && a.indexOf(n) === i);
  const sel = h('select', { onchange: (e) => { if (e.target.value) inp.value = e.target.value; } },
    h('option', { value: '' }, '大会のチームから選ぶ（任意）'), others.map((n) => h('option', { value: n, selected: n === current }, n)));
  const dlg = modal({ title: `TMの相手（${toHHMM(m.start_min)} ${courtName(cat.config, m.court)}）`, content: h('div', null,
    h('p', { style: { marginTop: 0 } }, h('b', null, realName), ' とトレーニングマッチをするチームを登録します。保護者の画面に「TM」と一緒に表示します。順位には入りません。'),
    h('label', { class: 'field' }, h('span', null, '大会のチームから選ぶ'), sel),
    h('label', { class: 'field' }, h('span', null, '相手チームの名前（大会に出ていないチームも入れられます）'), inp),
    h('div', { class: 'actions' },
      current ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => save('') }, '「相手は当日調整」に戻す') : null,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'キャンセル'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { if (!inp.value.trim()) return toast('相手チームの名前を入れてください', true); save(inp.value); } }, '登録する'))) });
  async function save(name) {
    if (await run(() => api('POST', `/api/admin/matches/${m.id}/tm-opponent`, { name }), name ? 'TMの相手を登録しました' : '「相手は当日調整」に戻しました')) { dlg.close(); await reload(); }
  }
}

// ===== 当日の棄権・キャンセル：チームを選び、残りの試合をまとめて相手の不戦勝にする =====
export async function openWithdraw(t, cat, reload) {
  const withdrawn = ((t.settings || {}).withdrawn || {})[cat.id] || cat.withdrawn_teams || [];
  const teams = cat.teams.filter((x) => !withdrawn.includes(x.id));
  const f = { teamId: teams[0] ? teams[0].id : null, tm: false };
  const body = h('div');
  const [w, l] = cat.config.forfeitScore || [3, 0];
  const dlg = modal({ title: `棄権・キャンセル（${cat.name}）`, content: body });
  const form = () => mount(body,
    h('p', { style: { marginTop: 0 } }, `当日のキャンセルやリタイアで試合ができなくなったチームを登録します。そのチームのまだ行っていない試合を、相手チームの不戦勝（${w}-${l}）としてまとめて確定します。`),
    h('label', { class: 'field' }, h('span', null, '棄権するチーム'), h('select', { onchange: (e) => { f.teamId = e.target.value; } },
      teams.map((x) => h('option', { value: x.id, selected: x.id === f.teamId }, `${x.group_label ? `${x.group_label}組　` : ''}${x.name}`)))),
    h('ul', { class: 'muted small' },
      h('li', null, 'すでに行った試合の結果は、そのまま残ります。'),
      h('li', null, '後で決まるトーナメントの試合に入った場合も、自動で相手の不戦勝になります。'),
      h('li', null, '間違えたときは、［時間の調整］の［直前の調整を元に戻す］で取り消せます（棄権の登録が直前のときだけ）。')),
    h('label', { class: 'check', style: { display: 'flex', gap: '8px', alignItems: 'flex-start', margin: '4px 0 10px' } },
      h('input', { type: 'checkbox', checked: f.tm, onchange: (e) => { f.tm = e.target.checked; } }),
      h('span', null, h('b', null, '空いた試合をトレーニングマッチ（TM）にする'), h('br'), h('span', { class: 'muted small' }, `日程や保護者の画面で、そのチームの名前の代わりに「トレーニングマッチ」と表示し、「TM（相手は当日調整）」と出します。順位は不戦勝（${w}-${l}）のままです。`))),
    withdrawn.length ? h('p', { class: 'small' }, `棄権済み：${withdrawn.map((x) => (teamMap(cat)[x] || {}).name).join('、')}`) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, 'キャンセル'),
      h('button', { class: 'btn btn-primary', type: 'button', disabled: !f.teamId, onclick: preview }, '確認する')));
  const preview = async () => {
    const r = await run(() => api('POST', `/api/admin/categories/${cat.id}/withdraw`, { teamId: f.teamId, dryRun: true }));
    if (!r) return;
    mount(body,
      h('p', { style: { marginTop: 0 } }, h('b', null, r.team), ` の棄権を登録します。次の${r.changes.length}試合が、相手チームの不戦勝で確定します。`, f.tm ? 'これらの試合は「トレーニングマッチ」として表示します。' : ''),
      r.changes.length ? h('div', { class: 'retime-list' }, h('table', { class: 'tbl' }, h('tbody', null, r.changes.map((x) => h('tr', null,
        h('td', null, toHHMM(x.start_min)), h('td', null, courtName(cat.config, x.court)), h('td', null, `${x.home} ${x.home_score}-${x.away_score} ${x.away}`)))))) : h('p', { class: 'muted' }, '今のところ対象の試合はありません（後で決まるトーナメントの試合は、決まった時点で反映されます）。'),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: form }, '戻る'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
          const ok = await run(() => api('POST', `/api/admin/categories/${cat.id}/withdraw`, { teamId: f.teamId, tm: f.tm }), `${r.team}の棄権を登録しました`);
          if (ok) { dlg.close(); await reload(); }
        } }, '棄権を登録する')));
  };
  form();
}


// ===== 審判用リンク（LINEで結果報告） =====
// 大会ごとのリンクを1本グループLINEに貼る。開いた人はLINEでログインして自チームを選び、自チームの試合の結果を送る。
// 本部の許可あり（既定）のときは、ここで「許可」した人だけが送れる。canSetApproval：許可の有無を変えられる（大会の管理者）
export function teamReportPanel(t, { canSetApproval = false, readonly = false, onChange = null } = {}) {
  const box = h('div', { class: 'stack small' }, h('p', { class: 'muted', style: { margin: 0 } }, '読み込んでいます…'));
  let d = null;
  const post = async (b, msg) => { const r = await run(() => api('POST', `/api/admin/tournaments/${t.id}/team-report`, b), msg); if (r) { d = r; draw(); onChange && onChange(); } };
  const act = async (m, action, msg) => { if (await run(() => api('POST', `/api/admin/team-reporters/${m.id}`, { action }), msg)) { await load(); onChange && onChange(); } };
  const load = async () => { try { d = await api('GET', `/api/admin/tournaments/${t.id}/team-report`); draw(); } catch (e) { mount(box, h('p', { class: 'muted' }, e.message)); } };
  const lineText = () => [`【${t.name}】試合結果の報告のお願い`, '試合が終わったら、下のリンクから自チームの試合の点数を送ってください。',
    d.approval ? '初めて開いたときは、自チームを選んでください（本部が許可すると送れるようになります）。' : '初めて開いたときは、自チームを選んでください。', d.url].join('\n');
  const mem = (m) => h('div', { class: 'tr-mem' },
    m.line_picture ? h('img', { src: m.line_picture, alt: '', width: 34, height: 34 }) : h('span', { class: 'tr-noimg', 'aria-hidden': 'true' }),
    h('div', null, h('b', null, m.line_name || '（名前なし）'), h('br'), h('span', { class: 'muted' }, `${m.team_name || '（チームなし）'}${m.used_count ? `・報告${m.used_count}回` : ''}`)),
    readonly ? null : h('div', { class: 'row' },
      m.status === 'pending' ? [h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => act(m, 'ok', '許可しました') }, '許可'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => act(m, 'denied', '断りました') }, '断る')]
      : m.status === 'denied' ? [h('button', { class: 'btn btn-sm', type: 'button', onclick: () => act(m, 'ok', '許可しました') }, '許可'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => act(m, 'remove', '削除しました') }, '削除')]
      : h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
        if (await confirmDialog('報告できないようにします', `${m.line_name || 'この人'}は、もう一度チームを選んで${d.approval ? '本部の許可を受ける' : '登録する'}まで、結果を送れなくなります。`, '取り消す', true)) act(m, 'remove', '取り消しました');
      } }, '取り消す')));
  function draw() {
    if (!d.line) return mount(box, h('p', { class: 'muted', style: { margin: 0 } }, 'LINE（LIFF）の設定がされていないため使えません。'));
    if (!d.on) {
      return mount(box,
        h('p', { style: { margin: 0 } }, 'リンクを1本グループLINEに貼ると、審判・コーチがLINEから自チームの試合の結果を送れます。届いた結果は「承認待ち」に入ります。'),
        readonly ? null : h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => post({ on: true }, '審判用リンクを作りました') }, '審判用リンクを作る'));
    }
    const pend = d.members.filter((m) => m.status === 'pending');
    const ok = d.members.filter((m) => m.status === 'ok');
    const ng = d.members.filter((m) => m.status === 'denied');
    mount(box,
      h('div', { class: 'rep-link-url' }, d.url),
      readonly ? null : h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } },
        h('a', { class: 'btn btn-sm btn-line', href: lineShareUrl(lineText()), target: '_blank', rel: 'noopener' }, 'LINEで送る'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(lineText()) }, '案内文をコピー'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(d.url) }, 'URLだけコピー')),
      canSetApproval && !readonly ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.approval, onchange: (e) => post({ approval: e.target.checked }, e.target.checked ? '本部が許可した人だけ送れるようにしました' : 'リンクを開いた人は誰でも送れるようにしました') }),
        h('span', null, '本部が許可した人だけ送れるようにする（おすすめ）'))
        : h('p', { class: 'muted', style: { margin: 0 } }, d.approval ? '本部が許可した人だけが送れます。' : 'リンクを開いた人は、許可なしで送れます。'),
      d.approval ? h('div', null, h('strong', null, `許可を待っている人（${pend.length}）`), pend.length ? pend.map(mem) : h('p', { class: 'muted', style: { margin: '4px 0 0' } }, 'いません')) : null,
      h('div', null, h('strong', null, `報告できる人（${ok.length}）`), ok.length ? ok.map(mem) : h('p', { class: 'muted', style: { margin: '4px 0 0' } }, 'まだいません')),
      ng.length ? h('div', null, h('strong', null, `断った人（${ng.length}）`), ng.map(mem)) : null,
      readonly ? null : h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } },
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          if (await confirmDialog('新しいリンクにします', '今のリンクは使えなくなります。新しいリンクをグループLINEに貼り直してください。登録した人はそのまま使えます。', '新しいリンクにする', true)) post({ reissue: true }, '新しいリンクにしました');
        } }, '新しいリンクにする'),
        h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => {
          if (await confirmDialog('審判用リンクを止めます', 'リンクから結果を送れなくなります。もう一度作ると、新しいリンクになります。', '止める', true)) post({ on: false }, '審判用リンクを止めました');
        } }, 'リンクを止める')));
  }
  load();
  return box;
}
