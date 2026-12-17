import { h, mount, closeOverlays } from './web-ui.js';

const root = document.getElementById('app');

// 今表示している画面のURL（ポップアップを開いたまま「戻る」を押されたときに、元のURLに戻すため）
let shownUrl = location.href;

// Cloudflare Web Analytics（アクセス数の計測）：保護者の画面と一般公開の画面だけで読み込む（本部・管理者の操作は数えない）
const CF_BEACON_TOKEN = 'cb88c92bde144208abee00ffb4f96acf';
let beaconLoaded = false;
function loadBeacon() {
  if (beaconLoaded || !CF_BEACON_TOKEN) return;
  beaconLoaded = true;
  const s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_BEACON_TOKEN }));
  document.head.append(s);
}

async function route() {
  shownUrl = location.href;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  document.body.classList.remove('has-bottom-nav');
  // 一番上へ戻すのは、次の画面を描いたあと。先に戻すと、読み込みの間だけ前の画面（大会の一覧など）の先頭が見えて、
  // 別の大会を選んだように見えてしまう
  const navigate = async (to) => { history.pushState(null, '', to); await route(); window.scrollTo(0, 0); };
  try {
    if (path.startsWith('/admin')) {
      const { admin } = await import('./web-admin.js');
      const res = await admin(root, path, navigate);
      // 右下の「？ 使い方を聞く」（ログインしているときだけ出る）
      import('./web-help.js').then((m) => m.mountHelp()).catch(() => {});
      return res;
    }
    // 一般公開（クラブのサイトに埋め込む）：大会の一覧と、大会ごとの結果
    if (/^\/(t|open)(\/|$)/.test(path)) loadBeacon();
    if (path === '/open') {
      const { openList } = await import('./web-viewer.js');
      return await openList(root);
    }
    let m = path.match(/^\/open\/([a-z0-9]+)$/);
    if (m) {
      const { viewer } = await import('./web-viewer.js');
      return await viewer(root, m[1], { open: true });
    }
    // 領収書（QR・LINEで受け取った人が開く）
    m = path.match(/^\/rcpt\/([a-z0-9]{24})$/);
    if (m) {
      const { receiptPage } = await import('./web-fee.js');
      return await receiptPage(root, m[1]);
    }
    // 試合ごとの結果報告（本部がLINEで送ったリンク）
    if (path === '/rep') {
      // LINE（LIFF）のURLから開いたときの入口
      const { liffLanding } = await import('./web-report.js');
      return await liffLanding(root);
    }
    // 審判用リンク（大会ごと。LINEでログインして自チームの試合を報告）
    m = path.match(/^\/rep\/team\/([a-z0-9]{24})$/);
    if (m) {
      const { teamReport } = await import('./web-report.js');
      return await teamReport(root, m[1]);
    }
    m = path.match(/^\/rep\/([a-z0-9]{24})$/);
    if (m) {
      const { report } = await import('./web-report.js');
      return await report(root, m[1]);
    }
    m = path.match(/^\/t\/([^/]+)$/);
    if (m) {
      const { viewer } = await import('./web-viewer.js');
      return await viewer(root, m[1]);
    }
    // チーム関係者向けの結果の登録ページは終了（閲覧ページへ案内する）
    m = path.match(/^\/r\/([^/]+)$/);
    if (m) {
      const slug = m[1];
      root.replaceChildren(Object.assign(document.createElement('main'), { className: 'wrap', innerHTML: '' }));
      const main = root.firstChild;
      main.style.cssText = 'padding:40px 20px;max-width:560px;margin:0 auto;line-height:1.8';
      const h1 = document.createElement('h1'); h1.textContent = 'このページは終了しました'; h1.style.fontSize = '1.3rem';
      const p = document.createElement('p'); p.textContent = '試合結果の登録は、大会本部で行います。試合の日程・結果は、閲覧ページでご覧ください。';
      const a = document.createElement('a'); a.href = `/t/${encodeURIComponent(slug)}`; a.textContent = '閲覧ページを開く'; a.className = 'btn btn-primary';
      main.append(h1, p, a);
      return;
    }
    if (path !== '/') return notFound();
    home();
  } catch (e) {
    console.error(e);
    // どのファイルで失敗したかを表示し、古いファイルを捨てて読み直せるようにする
    mount(root, h('div', { class: 'wrap', style: { marginTop: '40px' } }, h('div', { class: 'panel stack' },
      h('h2', null, '画面を表示できませんでした'),
      h('p', { style: { margin: 0 } }, '更新の直後は、古いファイルが残っていることがあります。下のボタンで読み直してください。'),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => {
        const u = new URL(location.href);
        u.searchParams.set('r', Date.now());
        location.replace(u.toString());
      } }, 'もう一度読み込む'),
      h('p', { class: 'muted small', style: { margin: 0, overflowWrap: 'anywhere' } }, `原因：${e && e.message ? e.message : String(e)}`))));
  }
}

// 存在しないURL：ログインの案内ではなく「見つかりません」と出し、トップへ戻れるようにする
function notFound() {
  document.title = 'ページが見つかりません';
  mount(root,
    h('main', { class: 'wrap stack', style: { marginTop: '48px', maxWidth: '560px' } },
      h('h1', { style: { fontSize: '1.3rem', margin: 0 } }, 'ページが見つかりません'),
      h('p', { style: { margin: 0 } }, 'URLが間違っているか、ページが移動した可能性があります。'),
      h('a', { class: 'btn btn-primary', href: '/' }, 'トップページへ')));
}

function home() {
  mount(root,
    h('header', { class: 'site-head' }, h('div', { class: 'wrap' }, h('h1', null, '少年サッカー 大会運営'))),
    h('main', { class: 'wrap stack', style: { marginTop: '24px' } },
      h('p', null, '試合結果は、大会本部から共有されたURLで見られます。'),
      h('a', { class: 'btn btn-primary', href: '/admin' }, '大会運営者のログイン')));
}

// 「戻る」：ポップアップが開いていれば閉じるだけにして、裏の画面はそのままにする（URLも元に戻す）
window.addEventListener('popstate', () => {
  if (closeOverlays()) { history.pushState(null, '', shownUrl); return; }
  route();
});
route();
