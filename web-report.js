// 試合ごとの結果報告のページ（/rep/<リンクの番号>）
// 本部がLINEで送ったリンクを開くと、その1試合だけが表示される。点数を入れて送ると「仮登録」になり、本部が承認して結果になる
import { api } from './web-api.js';
import { h, mount, toast, store } from './web-ui.js';

// ---------- LINE（LIFF）：LINEの中で開いたときに、LINEの名前・アイコンを一緒に送る ----------
let liffP = null;
function loadLiff() {
  if (!liffP) {
    liffP = new Promise((resolve, reject) => {
      if (window.liff) { resolve(window.liff); return; }
      const s = document.createElement('script');
      s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
      s.onload = () => resolve(window.liff);
      s.onerror = () => reject(new Error('LINEの部品を読み込めませんでした'));
      document.head.append(s);
    });
  }
  return liffP;
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
// LINEの中で開いていれば、名前・アイコン・確認用のトークンを返す（だめなら null。名前なしでも送れる）
async function lineProfile(liffId) {
  if (!liffId) return null;
  try {
    const liff = await withTimeout(loadLiff(), 6000);
    await withTimeout(liff.init({ liffId }), 6000);
    if (!liff.isLoggedIn()) return null;
    const p = await withTimeout(liff.getProfile(), 6000);
    return { name: p.displayName, picture: p.pictureUrl || '', token: () => liff.getIDToken() };
  } catch { return null; }
}
// LIFFのURL（https://liff.line.me/…/<番号>）から開いたときの最初のページ（/rep?liff.state=…）。LINEの部品が本来のページへ移動させる
export async function liffLanding(root) {
  mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card' }, h('p', null, '読み込んでいます…'))));
  try {
    const { liffId } = await api('GET', '/api/liff');
    if (!liffId) throw new Error('no liff');
    const liff = await withTimeout(loadLiff(), 8000);
    await withTimeout(liff.init({ liffId }), 8000);
    const st = new URLSearchParams(location.search).get('liff.state');
    const tm = st && st.match(/^\/?team\/([a-z0-9]{24})/); // 審判用リンク（大会ごと）
    if (tm && !/\/rep\/team\//.test(location.pathname)) { location.replace(`/rep/team/${tm[1]}`); return; }
    const m = st && st.match(/^\/?([a-z0-9]{24})/);
    if (m && !/\/rep\/[a-z0-9]{24}/.test(location.pathname)) location.replace(`/rep/${m[1]}`);
  } catch {
    mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card' }, h('h1', null, '結果の報告'), h('p', null, 'ページを開けませんでした。本部から届いたリンクを、もう一度開いてください。'))));
  }
}

export async function report(root, token) {
  const nameKey = 'rep:name';
  let data = null;
  const v = { h: 0, a: 0, hp: 0, ap: 0 };
  let reporter = store.get(nameKey, '');
  let sentNow = null;

  const load = async () => { data = await api('GET', `/api/report/${token}`); };
  try { await load(); } catch (e) {
    mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card' }, h('h1', null, '結果の報告'), h('p', null, e.message || 'このリンクは使えません'))));
    return;
  }
  document.title = `結果の報告 | ${data.tournament.name}`;
  if (data.match.sent) Object.assign(v, { h: data.match.sent.home ?? 0, a: data.match.sent.away ?? 0, hp: data.match.sent.home_pk ?? 0, ap: data.match.sent.away_pk ?? 0 });
  if (data.reporter && !reporter) reporter = data.reporter;
  // LINEの中で開いたときは、LINEの名前・アイコンで送る（本部の画面に表示される）
  const line = await lineProfile(data.liffId);

  const tie = () => data.match.pk && v.h === v.a;
  const scoreText = () => `${v.h} - ${v.a}${tie() ? `（PK ${v.hp} - ${v.ap}）` : ''}`;

  const head = () => {
    const m = data.match;
    return h('div', { class: 'rep-head' },
      h('div', { class: 'rep-t' }, data.tournament.name),
      h('div', { class: 'rep-meta' }, [data.category, m.day ? `${m.day}日目` : '', m.start, m.court].filter(Boolean).join('　')),
      h('div', { class: 'rep-label' }, m.label));
  };

  const step = (key, label, small) => {
    const out = h('output', { 'aria-live': 'polite' }, v[key]);
    const bump = (d) => {
      const before = tie();
      v[key] = Math.max(0, Math.min(99, v[key] + d));
      out.textContent = v[key];
      if (before !== tie()) showPk();
      const btn = root.querySelector('.rep-send'); if (btn) btn.textContent = `${scoreText()} で送る`;
    };
    return h('div', { class: `sc-step${small ? ' small' : ''}` },
      h('span', { class: 'sc-step-name' }, h('b', null, label)),
      h('span', { class: 'sc-step-ctl' },
        h('button', { type: 'button', class: 'sc-pm', 'aria-label': `${label}を1減らす`, onclick: () => bump(-1) }, '−'),
        out,
        h('button', { type: 'button', class: 'sc-pm plus', 'aria-label': `${label}を1増やす`, onclick: () => bump(1) }, '＋')));
  };
  // PK戦の欄は場所を空けたまま見せる・隠すだけ（ボタンの位置が動いて押し間違えないように）
  const showPk = () => {
    const pk = root.querySelector('.sc-pk');
    if (!pk) return;
    const on = tie();
    pk.classList.toggle('is-off', !on);
    pk.querySelectorAll('button').forEach((b) => { b.disabled = !on; });
  };

  const send = async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    if (tie() && v.hp === v.ap) return toast('PK戦の結果で勝敗が決まるように入力してください', true);
    btn.disabled = true;
    try {
      let idToken = null;
      try { idToken = line ? line.token() : null; } catch { idToken = null; }
      await api('POST', `/api/report/${token}`, { home_score: v.h, away_score: v.a, home_pk: tie() ? v.hp : null, away_pk: tie() ? v.ap : null, reporter, idToken });
      try { store.set(nameKey, reporter); } catch { /* 保存できなくても続ける */ }
      sentNow = scoreText();
      draw();
      window.scrollTo(0, 0);
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
      if (err.status === 409) { try { await load(); draw(); } catch { /* そのまま */ } }
    }
  };

  function draw() {
    const m = data.match;
    if (data.closed) {
      mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card' }, head(),
        h('p', { class: 'rep-closed' }, data.closed), h('p', { class: 'muted small' }, 'このページは閉じてかまいません。'))));
      return;
    }
    if (sentNow) {
      mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card' }, head(),
        h('div', { class: 'sc-done' },
          h('div', { class: 'sc-done-mark', 'aria-hidden': 'true' }, '✓'),
          h('strong', null, '送信しました'),
          h('p', null, `${m.home}  ${sentNow}  ${m.away}`),
          h('p', { class: 'muted small' }, '本部が確認して、結果になります。間違えたときは、本部が確定する前なら送り直せます。'),
          h('button', { class: 'btn btn-block', type: 'button', onclick: () => { sentNow = null; draw(); } }, '入力をやり直す')))));
      return;
    }
    mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card stack' }, head(),
      m.sent ? h('p', { class: 'notice', style: { margin: 0 } }, `送信済みです（${m.sent.home} - ${m.sent.away}）。本部の確認待ちです。直すときは、入れ直してもう一度送ってください。`) : null,
      h('p', { class: 'muted small', style: { margin: 0 } }, '＋と−で点数を入れて、下のボタンで送ってください。'),
      step('h', m.home),
      step('a', m.away),
      m.pk ? h('div', { class: 'sc-pk' }, h('div', { class: 'small', style: { fontWeight: 700 } }, '同点のため、PK戦の結果を入力'),
        step('hp', `${m.home}（PK）`, true), step('ap', `${m.away}（PK）`, true)) : null,
      line ? h('div', { class: 'rep-line' },
        line.picture ? h('img', { src: line.picture, alt: '', width: 40, height: 40 }) : h('span', { class: 'rep-line-noimg', 'aria-hidden': 'true' }),
        h('div', null, h('b', null, line.name), h('div', { class: 'muted small' }, 'LINEの名前とアイコンで本部に送ります')))
        : h('label', { class: 'field' }, h('span', null, 'お名前（任意）'),
          h('input', { type: 'text', maxlength: 20, value: reporter, placeholder: '例：審判 山田', autocomplete: 'name', oninput: (e) => { reporter = e.target.value; } })),
      h('button', { class: 'btn btn-primary btn-block rep-send', type: 'button', onclick: send }, `${scoreText()} で送る`),
      h('p', { class: 'muted small', style: { margin: 0 } }, '送った結果は、本部が確認してから公開されます。'))));
    showPk();
  }
  draw();
}

// ---------- 審判用リンク（大会ごと）：LINEでログインして自チームを選び、自チームの試合の結果を送る ----------
// /rep/team/<番号>。LINEの名前・アイコンで本人を確かめる（LINEで開けないときは送れない）
export async function teamReport(root, token) {
  const shell = (...kids) => mount(root, h('main', { class: 'wrap rep' }, h('div', { class: 'rep-card stack' }, ...kids)));
  const fatal = (msg) => shell(h('h1', { style: { fontSize: '1.15rem', margin: 0 } }, '結果の報告'), h('p', null, msg));
  shell(h('p', null, '読み込んでいます…'));
  let info;
  try { info = await api('GET', `/api/team-report/${token}`); } catch (e) { fatal(e.message || 'このリンクは使えません'); return; }
  document.title = `結果の報告 | ${info.tournament.name}`;
  const head = (sub) => h('div', { class: 'rep-head' }, h('div', { class: 'rep-t' }, info.tournament.name), h('div', { class: 'rep-label' }, sub || '審判・コーチの結果報告'));
  if (info.closed) { shell(head(), h('p', { class: 'rep-closed' }, info.closed)); return; }
  if (!info.liffId) { fatal('LINEの設定がされていないため、このページは使えません。本部に連絡してください。'); return; }
  // LINEでログイン（LINEの外のブラウザで開いたときは、LINEのログイン画面へ）
  let liff;
  try {
    liff = await withTimeout(loadLiff(), 8000);
    await withTimeout(liff.init({ liffId: info.liffId }), 8000);
    if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
  } catch { fatal('LINEに接続できませんでした。LINEのトークから、このリンクをもう一度開いてください。'); return; }
  const idToken = () => { try { return liff.getIDToken(); } catch { return null; } };

  let st = null; // /me の結果
  let pickCat = info.categories[0] ? info.categories[0].id : null;
  let q = '';
  let open = null; // 入力中の試合
  const v = { h: 0, a: 0, hp: 0, ap: 0 };
  const load = async () => { st = await api('POST', `/api/team-report/${token}/me`, { idToken: idToken() }); };
  try { await load(); } catch (e) { fatal(e.message); return; }

  const who = () => h('div', { class: 'rep-line' },
    st.me.picture ? h('img', { src: st.me.picture, alt: '', width: 40, height: 40 }) : h('span', { class: 'rep-line-noimg', 'aria-hidden': 'true' }),
    h('div', { style: { minWidth: 0, flex: 1 } }, h('b', null, st.me.name),
      h('div', { class: 'muted small' }, st.member && st.member.team ? st.member.team.name : 'LINEの名前とアイコンで登録します')),
    st.member && st.member.status !== 'denied' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { st.member = null; draw(); } }, 'チームを変更') : null);
  const refresh = async (btn) => { if (btn) btn.disabled = true; try { await load(); draw(); } catch (e) { toast(e.message, true); if (btn) btn.disabled = false; } };

  // 自チームを選ぶ
  function pickView() {
    const cat = info.categories.find((c) => c.id === pickCat) || info.categories[0];
    let chosen = null;
    const list = h('div', { class: 'tr-teams' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: true, onclick: async (e) => {
      if (!chosen) return;
      e.currentTarget.disabled = true;
      try { await api('POST', `/api/team-report/${token}/join`, { idToken: idToken(), teamId: chosen }); await load(); draw(); window.scrollTo(0, 0); }
      catch (err) { toast(err.message, true); e.currentTarget.disabled = false; }
    } }, 'このチームで登録する');
    const fill = () => {
      const k = q.trim().toLowerCase();
      const ts = (cat ? cat.teams : []).filter((x) => !k || x.name.toLowerCase().includes(k));
      mount(list, ts.length ? ts.map((x) => h('button', { type: 'button', class: `tr-team${chosen === x.id ? ' is-on' : ''}`, onclick: () => { chosen = x.id; btn.disabled = false; fill(); } },
        h('span', { class: 'tr-team-mark', 'aria-hidden': 'true' }, x.name.slice(0, 1)), h('span', { class: 'tr-team-name' }, x.name), x.group ? h('small', { class: 'muted' }, `${x.group}組`) : null))
        : h('p', { class: 'muted small' }, '見つかりません'));
    };
    fill();
    return [head(), who(),
      h('h2', { style: { fontSize: '1.05rem', margin: '4px 0 0' } }, '自チームを選んでください'),
      info.categories.length > 1 ? h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, info.categories.map((c) => h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(c.id === pickCat), onclick: () => { pickCat = c.id; draw(); } }, c.name))) : null,
      h('input', { type: 'search', placeholder: 'チーム名で探す', value: q, 'aria-label': 'チーム名で探す', oninput: (e) => { q = e.target.value; fill(); } }),
      list, btn,
      h('p', { class: 'muted small', style: { margin: 0 } }, info.approval ? '登録すると、本部が確認して許可します。許可されると、自チームの試合の結果を送れるようになります。' : '登録すると、自チームの試合の結果を送れるようになります。')];
  }

  const tie = () => open && open.pk && v.h === v.a;
  const scoreText = () => `${v.h} - ${v.a}${tie() ? `（PK ${v.hp} - ${v.ap}）` : ''}`;
  const stepper = (key, label, small) => {
    const out = h('output', { 'aria-live': 'polite' }, v[key]);
    const bump = (d) => {
      const before = tie();
      v[key] = Math.max(0, Math.min(99, v[key] + d)); out.textContent = v[key];
      if (before !== tie()) { const pk = root.querySelector('.sc-pk'); if (pk) { pk.classList.toggle('is-off', !tie()); pk.querySelectorAll('button').forEach((b) => { b.disabled = !tie(); }); } }
      const b = root.querySelector('.rep-send'); if (b) b.textContent = `${scoreText()} で送る`;
    };
    return h('div', { class: `sc-step${small ? ' small' : ''}` }, h('span', { class: 'sc-step-name' }, h('b', null, label)),
      h('span', { class: 'sc-step-ctl' },
        h('button', { type: 'button', class: 'sc-pm', 'aria-label': `${label}を1減らす`, onclick: () => bump(-1) }, '−'), out,
        h('button', { type: 'button', class: 'sc-pm plus', 'aria-label': `${label}を1増やす`, onclick: () => bump(1) }, '＋')));
  };
  const when = (m) => [m.day ? `${m.day}日目` : '', m.start, m.court].filter(Boolean).join('　');

  // 点数を入れて送る
  function inputView() {
    const m = open;
    const send = async (e) => {
      const btn = e.currentTarget;
      if (tie() && v.hp === v.ap) return toast('PK戦の結果で勝敗が決まるように入力してください', true);
      btn.disabled = true;
      try {
        await api('POST', `/api/team-report/${token}/report`, { idToken: idToken(), matchId: m.id, home_score: v.h, away_score: v.a, home_pk: tie() ? v.hp : null, away_pk: tie() ? v.ap : null });
        toast('送信しました。本部が確認して結果になります');
        open = null; await load(); draw(); window.scrollTo(0, 0);
      } catch (err) { toast(err.message, true); btn.disabled = false; if (err.status === 409) { open = null; await refresh(); } }
    };
    const pkOn = tie();
    return [h('div', { class: 'rep-head' }, h('div', { class: 'rep-t' }, info.tournament.name), h('div', { class: 'rep-meta' }, [st.category, when(m)].filter(Boolean).join('　')), h('div', { class: 'rep-label' }, m.label)),
      m.status === 'provisional' ? h('p', { class: 'notice', style: { margin: 0 } }, '送信済みです。本部の確認待ちです。直すときは、入れ直してもう一度送ってください。') : null,
      h('p', { class: 'muted small', style: { margin: 0 } }, '＋と−で点数を入れて、下のボタンで送ってください。'),
      stepper('h', m.home), stepper('a', m.away),
      m.pk ? h('div', { class: `sc-pk${pkOn ? '' : ' is-off'}` }, h('div', { class: 'small', style: { fontWeight: 700 } }, '同点のため、PK戦の結果を入力'),
        stepper('hp', `${m.home}（PK）`, true), stepper('ap', `${m.away}（PK）`, true)) : null,
      who(),
      h('button', { class: 'btn btn-primary btn-block rep-send', type: 'button', onclick: send }, `${scoreText()} で送る`),
      h('button', { class: 'btn btn-block', type: 'button', onclick: () => { open = null; draw(); } }, '試合の一覧に戻る'),
      h('p', { class: 'muted small', style: { margin: 0 } }, '送った結果は、本部が確認してから公開されます。')];
  }

  // 報告できる試合の一覧（自チームの試合。審判を担当する試合には印）
  function listView() {
    const ms = st.matches || [];
    const todo = ms.filter((m) => m.ready && m.status !== 'confirmed');
    const done = ms.filter((m) => m.status === 'confirmed');
    const later = ms.filter((m) => !m.ready);
    const card = (m) => {
      const can = m.ready && m.status !== 'confirmed';
      const sc = m.score ? `${m.score.home} - ${m.score.away}${m.score.home_pk != null ? `（PK ${m.score.home_pk}-${m.score.away_pk}）` : ''}` : '';
      return h(can ? 'button' : 'div', { type: can ? 'button' : undefined, class: `tr-match${can ? ' can' : ''}`, onclick: can ? () => {
        open = m; Object.assign(v, m.status === 'provisional' && m.score ? { h: m.score.home, a: m.score.away, hp: m.score.home_pk || 0, ap: m.score.away_pk || 0 } : { h: 0, a: 0, hp: 0, ap: 0 });
        draw(); window.scrollTo(0, 0);
      } : undefined },
        h('div', { class: 'tr-match-top' }, h('span', null, when(m)), h('span', { class: 'tr-tags' },
          m.ref ? h('span', { class: 'tr-tag ref' }, m.ref === '審' ? '審判を担当' : m.ref === '前審' ? '前半の審判' : '後半の審判') : null,
          m.status === 'confirmed' ? h('span', { class: 'tr-tag done' }, '確定') : m.status === 'provisional' ? h('span', { class: 'tr-tag sent' }, '送信済み') : null)),
        h('div', { class: 'tr-match-body' }, h('div', null, h('div', { class: 'muted small' }, m.label), h('b', null, m.home), h('br'), h('b', null, m.away)),
          sc ? h('span', { class: 'tr-score' }, sc) : can ? h('span', { class: 'tr-go' }, '入力') : null));
    };
    return [head(), who(),
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center' } }, h('h2', { style: { fontSize: '1.05rem', margin: 0 } }, '報告できる試合'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => refresh(e.currentTarget) }, '更新')),
      todo.length ? todo.map(card) : h('p', { class: 'muted small', style: { margin: 0 } }, 'いま報告できる試合はありません。'),
      later.length ? [h('div', { class: 'muted small', style: { fontWeight: 700 } }, '対戦相手が決まっていない試合'), later.map(card)] : null,
      done.length ? [h('div', { class: 'muted small', style: { fontWeight: 700 } }, '確定した試合'), done.map(card)] : null,
      h('p', { class: 'muted small', style: { margin: 0 } }, '表示されるのは自チームの試合だけです。送った結果は、本部が確認してから公開されます。')];
  }

  function draw() {
    const mem = st.member;
    if (!mem || !mem.team) return shell(...pickView());
    if (mem.status === 'denied') return shell(head(), who(), h('p', { class: 'rep-closed' }, '本部が報告を許可していません。'), h('p', { class: 'muted small', style: { margin: 0 } }, '心当たりがないときは、本部に連絡してください。'));
    if (mem.status === 'pending') {
      return shell(head(), who(), h('div', { class: 'sc-done' }, h('div', { class: 'sc-done-mark', 'aria-hidden': 'true' }, '…'), h('strong', null, '本部の許可を待っています'),
        h('p', { class: 'muted small' }, '本部が許可すると、自チームの試合の結果を送れるようになります。少し待ってから「更新」を押してください。'),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: (e) => refresh(e.currentTarget) }, '更新')));
    }
    if (open) return shell(...inputView());
    return shell(...listView());
  }
  draw();
}

// 本部の画面：試合を選んで報告のリンクを出す（LINEで送る・コピー・その場でQRを見せる・取り消す）
export async function openReportLink({ t, m, home, away, when, onChange }) {
  const { modal, confirmDialog, copyText, lineShareUrl, formatUpdated } = await import('./web-ui.js');
  const { qrDataUrl } = await import('./web-qr.js');
  let r;
  try { r = await api('POST', `/api/admin/matches/${m.id}/report-link`); } catch (e) { toast(e.message, true); return; }
  const text = [`【${t.name}】結果の報告のお願い`, `${when}　${m.label}`, `${home} − ${away}`, '', '試合が終わったら、下のリンクを開いて点数を入れて送ってください（この試合だけの入力ページです）。', r.url].join('\n');
  let qr = null;
  const qrBox = h('div');
  const content = h('div', { class: 'stack' },
    h('p', { style: { margin: 0 } }, h('b', null, `${home} − ${away}`), h('br'), h('span', { class: 'muted small' }, `${when}　${m.label}`)),
    r.used_at ? h('p', { class: 'notice', style: { margin: 0 } }, `このリンクから報告が届いています（${r.reporter || '名前なし'}・${formatUpdated(r.used_at)}）。「結果」の仮登録から承認してください。`) : null,
    h('p', { class: 'muted small', style: { margin: 0 } }, '送った人がこのリンクを開くと、この試合だけの入力ページが開きます。届いた点数は「仮登録」になり、本部が承認すると結果になります。'),
    h('div', { class: 'rep-link-url' }, r.url),
    qrBox);
  modal({ title: '結果報告のリンク', content, actions: [
    { label: '取り消す', kind: 'btn-ghost', onClick: async () => {
      if (!(await confirmDialog('リンクを取り消します', 'このリンクは使えなくなります。もう一度送るときは、新しいリンクを発行します。', '取り消す', true))) return true;
      try { await api('POST', `/api/admin/report-links/${r.id}/revoke`); toast('リンクを取り消しました'); onChange && onChange(); } catch (e) { toast(e.message, true); return true; }
      return false;
    } },
    { label: 'QRを表示', onClick: async () => {
      qr = qr ? null : qrDataUrl(r.url);
      mount(qrBox, qr ? h('img', { class: 'rep-link-qr', src: qr, alt: '報告ページのQRコード' }) : null);
      return true;
    } },
    { label: '文をコピー', onClick: async () => { await copyText(text); return true; } },
    { label: 'LINEで送る', kind: 'btn-line', onClick: async () => { window.open(lineShareUrl(text), '_blank', 'noopener'); return true; } },
  ] });
}
