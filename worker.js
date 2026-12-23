// 画面のファイル（HTML・CSS・JavaScript）はWorkerに同梱して配信する。
// これにより、すべてのファイルを1つのフォルダに並べたまま動かせる。
import INDEX_HTML from './index.html';
import APP_CSS from './app.css';
import MANIFEST from './manifest.webmanifest';
import { FAVICON_SVG, ICONS } from './icons.js';
import WEB_APP from './web-app.js';
import WEB_API from './web-api.js';
import WEB_UI from './web-ui.js';
import WEB_VIEWS from './web-views.js';
import WEB_VIEWER from './web-viewer.js';
import WEB_RELATIVE from './web-relative.js';
import WEB_ADMIN from './web-admin.js';
import WEB_PRINT from './web-print.js';
import WEB_OUTLINE from './web-outline.js';
import WEB_QR from './web-qr.js';
import WEB_XLSX from './web-xlsx.js';
import WEB_PAMPHLET from './web-pamphlet.js';
import WEB_POSTER from './web-poster.js';
import WEB_SCORE from './web-score.js';
import WEB_TEAMMASTER from './web-teammaster.js';
import WEB_REPORT from './web-report.js';
import WEB_FEE from './web-fee.js';
import WEB_OPS from './web-ops.js';
import WEB_CLOSING from './web-closing.js';
import WEB_HELP from './web-help.js';
import WEB_EVENTS from './web-events.js';
import WEB_LOGO from './web-logo.js';
import WEB_LOGO_ENGINE from './web-logo-engine.js';
import DEMO_BUNDLE from './demo/demo-bundle.json'; // デモ大会（12チーム・3リーグ・上位/下位トーナメント）のバックアップ
import SCHEMA_SQL from './schema.sql';
import { KB, searchKB, cardText } from './help-kb.js'; // 使い方のナレッジ（？ 使い方を聞く）
import { normKey, normPref, splitPref, stripSuffix } from './teamnorm.js';
import { normalizeConfig, matchLength, matchLengthFor, courtName, dayOf, dayConfig, slotTimes, toHHMM as hhmm } from './time.js';
import { assignGroups, shuffle } from './grouping.js';
import { generateCategory, applyTimes, planDelay, scheduleWarnings, lenOfSlots, gapOfSlots } from './schedule.js';
import { evaluateCategory } from './standings.js';
import { issueAdmin, readAdmin, getCookie, hashPassword, verifyPassword, issueRelative, isRelative, rateLimit, clearRateLimit, safeEqual, cookie } from './auth.js';

// ---------- 共通 ----------

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

const now = () => new Date().toISOString();

// 閲覧ページ・結果の登録ページのデータを、版ごとに一時保存して使い回す。
// 大会の版が変わるまで内容は同じなので、同じ拠点に来た問い合わせはデータベースを読まずに返せる。
// 同時に大勢から問い合わせが来たときも、読み込みは1回にまとめる（読み込み中の処理を共有）。
const PAYLOAD_CACHE = new Map();
const PAYLOAD_PENDING = new Map();
const jsonText = (text, how) => new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Payload-Cache': how } });
async function cachedPayload(key, origin, build) {
  if (PAYLOAD_CACHE.has(key)) return jsonText(PAYLOAD_CACHE.get(key), 'hit');
  // 独自ドメインでは Cache API（拠点の共有キャッシュ）も使う。workers.dev では使えないので、そのときは何もしない
  const ckey = new Request(`${origin}/__payload/${encodeURIComponent(key)}`);
  let cache = null;
  try { cache = caches.default; const hit = await cache.match(ckey); if (hit) { const text = await hit.text(); remember(key, text); return jsonText(text, 'edge'); } } catch { cache = null; }
  const shared = PAYLOAD_PENDING.has(key);
  if (!shared) {
    PAYLOAD_PENDING.set(key, (async () => {
      try {
        const text = JSON.stringify(await build());
        remember(key, text);
        if (cache) { try { await cache.put(ckey, new Response(text, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } })); } catch { /* 使えない環境では無視 */ } }
        return text;
      } finally { PAYLOAD_PENDING.delete(key); }
    })());
  }
  return jsonText(await PAYLOAD_PENDING.get(key), shared ? 'shared' : 'miss');
}
function remember(key, text) {
  PAYLOAD_CACHE.set(key, text);
  while (PAYLOAD_CACHE.size > 40) PAYLOAD_CACHE.delete(PAYLOAD_CACHE.keys().next().value); // 古いものから捨てる
}
const uid = () => crypto.randomUUID();
// 保護者向けのURL（/t/…）の文字列。今後作る大会は20文字（約100ビット）で、推測は事実上不可能。発行済みの大会（10文字）はそのまま使える
const randomSlug = (n = 20) => {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
};
const randomPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}

// 忘れ物の写真（画面側でJPEGに圧縮して送る。上限はバナーと同じ）
function checkPhoto(v) {
  if (typeof v !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(v)) fail(400, '写真は PNG・JPEG・WebP の画像を選んでください');
  if (v.length > MAX_BANNER) fail(400, '写真が大きすぎます。もう一度選び直してください');
  return v;
}
const MAX_LOGO = 300_000;
function checkLogo(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(v)) fail(400, 'ロゴは PNG・JPEG・WebP・SVG の画像を選んでください');
  if (v.length > MAX_LOGO) fail(400, 'ロゴの画像が大きすぎます（300KBまで）');
  return v;
}

// 名前などの長さを制限する（表示崩れや極端に大きなデータを防ぐ）
const clip = (v, max = 100) => String(v ?? '').trim().slice(0, max);

const intOrNull = (v) => (v === '' || v == null ? null : Math.max(0, Math.min(99, Math.trunc(Number(v)))));

// ---------- データベースの項目の自動追加 ----------
// 新しい版で増えた項目を、初回アクセス時に自動で追加する（コンソールでの作業を不要にするため）
let schemaChecked = false;
async function ensureSchema(db) {
  if (schemaChecked) return;
  // まっさらなデータベース（新しい環境）のときだけ、schema.sql で表をまとめて作る。既存のデータベースでは何もしない
  const hasBase = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tournaments'").first();
  if (!hasBase) {
    const stmts = String(SCHEMA_SQL).split('\n').map((l) => l.replace(/--.*$/, '')).join('\n')
      .split(';').map((x) => x.trim()).filter(Boolean)
      .map((x) => x.replace(/^CREATE (TABLE|INDEX|UNIQUE INDEX) (?!IF NOT EXISTS)/i, 'CREATE $1 IF NOT EXISTS '));
    await db.batch(stmts.map((x) => db.prepare(x)));
  }
  const cols = (await db.prepare('PRAGMA table_info(tournaments)').all()).results.map((c) => c.name);
  if (!cols.includes('end_date')) {
    try { await db.prepare('ALTER TABLE tournaments ADD COLUMN end_date TEXT').run(); }
    catch (e) { if (!/duplicate column/i.test(String(e))) throw e; }
  }
  if (!cols.includes('owner_id')) {
    try { await db.prepare('ALTER TABLE tournaments ADD COLUMN owner_id TEXT').run(); }
    catch (e) { if (!/duplicate column/i.test(String(e))) throw e; }
  }
  if (!cols.includes('settings')) {
    try { await db.prepare('ALTER TABLE tournaments ADD COLUMN settings TEXT').run(); }
    catch (e) { if (!/duplicate column/i.test(String(e))) throw e; }
  }
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map((r) => r.name);
  if (!tables.includes('users')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, login_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, region TEXT, role TEXT NOT NULL DEFAULT 'region',
        pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, iterations INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, session_ver INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_login_at TEXT)`),
    ]);
  }
  if (!tables.includes('assets') || !tables.includes('lost_items') || !tables.includes('presets')) {
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, owner TEXT NOT NULL, image TEXT NOT NULL, created_at TEXT NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_assets_owner ON assets(owner)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS lost_items (id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL, image TEXT, note TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_lost_tournament ON lost_items(tournament_id)'),
      db.prepare('CREATE TABLE IF NOT EXISTS presets (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)'),
    ]);
  }
  // 当日の時間の調整の履歴（「直前の調整を元に戻す」用）。無いときだけ追加する（既存の表は変更しない）
  if (!tables.includes('time_history')) {
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS time_history (id TEXT PRIMARY KEY, category_id TEXT NOT NULL, label TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_time_history_category ON time_history(category_id)'),
    ]);
  }
  if (!tables.includes('sponsors') || !tables.includes('sponsor_clicks')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS sponsors (id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL, name TEXT NOT NULL, url TEXT NOT NULL,
        image TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsors_tournament ON sponsors(tournament_id)'),
      db.prepare('CREATE TABLE IF NOT EXISTS sponsor_clicks (sponsor_id TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sponsor_id, day))'),
    ]);
  }
  const addCol = async (tb, col, def) => {
    const cs = (await db.prepare(`PRAGMA table_info(${tb})`).all()).results.map((c) => c.name);
    if (!cs.length || cs.includes(col)) return false;
    try { await db.prepare(`ALTER TABLE ${tb} ADD COLUMN ${col} ${def}`).run(); return true; }
    catch (e) { if (!/duplicate column/i.test(String(e))) throw e; return false; }
  };
  for (const tb of ['templates', 'presets']) {
    await addCol(tb, 'owner_id', 'TEXT');
    // 全体管理者のものを地域管理者に公開するか。追加した時点の既存分は、これまでどおり公開のまま引き継ぐ
    if (await addCol(tb, 'shared', 'INTEGER NOT NULL DEFAULT 0')) {
      await db.prepare(`UPDATE ${tb} SET shared = 1 WHERE owner_id IS NULL OR owner_id = 'root'`).run();
    }
  }
  // スコア管理者：発行した管理者（parent_id）と担当する大会（scope：JSON。空ならすべて）
  await addCol('users', 'parent_id', 'TEXT');
  await addCol('users', 'scope', 'TEXT');
  await addCol('users', 'plan', 'TEXT');
  // 結果報告をLINE（LIFF）から送ったとき：LINEの名前・アイコン（LINEに問い合わせて確かめたもの）
  for (const col of ['line_name', 'line_picture', 'line_sub']) await addCol('report_links', col, 'TEXT');
  await addCol('matches', 'reported_pic', 'TEXT');
  // 販売用：Stripe の契約（月額）。解約予定日・期間の終わりは表示用
  for (const col of ['stripe_customer_id', 'stripe_subscription_id', 'sub_status', 'period_end', 'cancel_at']) await addCol('users', col, 'TEXT');
  await addCol('users', 'stripe_live', 'TEXT'); // Stripe の本番（'1'）とテスト（それ以外）のどちらで作った顧客か
  await db.prepare('CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, received_at TEXT NOT NULL)').run();
  // 販売用：招待リンク（システム管理者が発行。24時間・1人だけ。リンクはハッシュで保存）
  await db.prepare(`CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, note TEXT, created_at TEXT NOT NULL, expires_at INTEGER NOT NULL,
    used_at TEXT, used_email TEXT, user_id TEXT, revoked INTEGER NOT NULL DEFAULT 0)`).run(); // 販売用の料金プラン（空＝無料、paid＝有料、ended＝契約終了で閲覧のみ）
  // 全体管理者の大会を地域管理者に共有（'all' = すべての地域管理者、["ユーザーID", ...] = 選んだ地域管理者）
  await addCol('tournaments', 'shared_with', 'TEXT');
  // 閲覧ページ向けの版：保護者に見える内容が変わったときだけ上げる（関係者の仮登録では上げない）
  await addCol('tournaments', 'pub_rev', 'INTEGER NOT NULL DEFAULT 0');
  // チームマスタ（全国で1つ）と、大会のチームの都道府県・元にしたマスタ。どちらも追加するだけで、既存のデータは変えない
  if (!tables.includes('team_master')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS team_master (id TEXT PRIMARY KEY, name TEXT NOT NULL, short_name TEXT, prefecture TEXT, logo TEXT,
        norm TEXT NOT NULL, owner_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_team_master_norm ON team_master(norm)'),
    ]);
  }
  // 試合ごとの結果報告のリンク（本部がLINEで送る。届いた結果は「仮登録」になり、本部が承認する）
  // チームの入れ替えの記録（当日、来られないチームの枠に別のチームを入れる。元に戻せるように前の情報を残す。追加のみ）
  if (!tables.includes('team_swaps')) {
    await db.prepare('CREATE TABLE IF NOT EXISTS team_swaps (id TEXT PRIMARY KEY, team_id TEXT NOT NULL, tournament_id TEXT NOT NULL, created_at TEXT NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL, by_user TEXT, undone_at TEXT)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_team_swaps_t ON team_swaps(tournament_id)').run();
  }
  if (!tables.includes('report_links')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS report_links (id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL, match_id TEXT NOT NULL, created_by TEXT,
        created_at TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, used_at TEXT, used_count INTEGER NOT NULL DEFAULT 0, reporter TEXT)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_report_links_match ON report_links(match_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_report_links_tournament ON report_links(tournament_id)'),
    ]);
  }
  // 審判用リンク（LINEで報告）で登録した人（追加のみ）
  if (!tables.includes('team_reporters')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS team_reporters (id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL, line_sub TEXT NOT NULL, line_name TEXT, line_picture TEXT,
        team_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, decided_at TEXT, decided_by TEXT, used_count INTEGER NOT NULL DEFAULT 0, used_at TEXT)`),
      db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_team_reporters_t_sub ON team_reporters(tournament_id, line_sub)'),
    ]);
  }
  // 販売用：メールのリンクでログイン（追加のみ）
  if (!tables.includes('login_tokens')) {
    await db.prepare('CREATE TABLE IF NOT EXISTS login_tokens (hash TEXT PRIMARY KEY, email TEXT NOT NULL, kind TEXT NOT NULL, name TEXT, expires_at INTEGER NOT NULL, used_at INTEGER, created_at TEXT NOT NULL)').run();
  }
  // 紹介ページ（/lp/）の「使ってみたい」（匿名。追加のみ）
  if (!tables.includes('lp_interest')) {
    await db.prepare('CREATE TABLE IF NOT EXISTS lp_interest (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, scene TEXT)').run();
  }
  // 参加費・領収書（追加のみ。既存の表は変更しない）
  if (!tables.includes('receipts')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS issuers (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, title TEXT, rep TEXT,
        address TEXT, tel TEXT, reg_no TEXT, seal TEXT, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE TABLE IF NOT EXISTS seals (hash TEXT PRIMARY KEY, data TEXT NOT NULL)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS fee_settings (tournament_id TEXT PRIMARY KEY, amount INTEGER, purpose TEXT, issuer_id TEXT, updated_at TEXT NOT NULL)`),
      db.prepare(`CREATE TABLE IF NOT EXISTS fees (tournament_id TEXT NOT NULL, team_id TEXT NOT NULL, amount INTEGER, note TEXT, status TEXT NOT NULL DEFAULT 'unpaid',
        method TEXT, paid_at TEXT, paid_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (tournament_id, team_id))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, tournament_id TEXT NOT NULL, team_id TEXT NOT NULL,
        no TEXT NOT NULL, addressee TEXT NOT NULL, amount INTEGER NOT NULL, tax_amount INTEGER, purpose TEXT, issued_on TEXT NOT NULL, issuer TEXT NOT NULL,
        delivery TEXT, method TEXT, status TEXT NOT NULL DEFAULT 'valid', void_reason TEXT, reissue_of TEXT, created_by TEXT, created_at TEXT NOT NULL,
        voided_at TEXT, voided_by TEXT)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_receipts_tournament ON receipts(tournament_id)'),
      db.prepare('CREATE TABLE IF NOT EXISTS receipt_counters (k TEXT PRIMARY KEY, last INTEGER NOT NULL)'),
    ]);
  }
  // 発行元のゴム印の画像（追加のみ）。use_stamp＝1 のとき、文字の代わりにゴム印の画像を印字する
  await addCol('issuers', 'stamp', 'TEXT');
  await addCol('issuers', 'use_stamp', 'INTEGER NOT NULL DEFAULT 0');
  await addCol('teams', 'prefecture', 'TEXT');
  await addCol('teams', 'master_id', 'TEXT');
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_teams_master ON teams(master_id)').run();
  // お知らせ（保護者の画面のいちばん上）・閉会の確認・LINEの定型文（いずれも追加のみ）
  // 使い方を聞く：AIの回数（1日・人ごと）と、質問の記録（ナレッジの見直しに使う）。追加のみ
  if (!tables.includes('help_usage')) {
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS help_usage (day TEXT NOT NULL, uid TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, uid))'),
      db.prepare('CREATE TABLE IF NOT EXISTS help_log (id TEXT PRIMARY KEY, at TEXT NOT NULL, uid TEXT, q TEXT NOT NULL, cards TEXT, ai INTEGER NOT NULL DEFAULT 0)'),
    ]);
  }
  if (!tables.includes('notices') || !tables.includes('closing_checks') || !tables.includes('msg_templates')) {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL, text TEXT NOT NULL, image TEXT, sort INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'on', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_notices_tournament ON notices(tournament_id)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS closing_checks (tournament_id TEXT NOT NULL, team_id TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, memo TEXT,
        updated_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (tournament_id, team_id))`),
      db.prepare(`CREATE TABLE IF NOT EXISTS msg_templates (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_msg_templates_owner ON msg_templates(owner_id)'),
    ]);
  }
  schemaChecked = true;
}

// 開催期間（開始日〜終了日、最大4日）
const MAX_DAYS = 4;
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function tournamentDates(t) {
  if (!t.date) return [];
  const out = [t.date];
  if (t.end_date && t.end_date > t.date) {
    for (let i = 1; i < MAX_DAYS; i++) {
      const d = addDays(t.date, i);
      if (d > t.end_date) break;
      out.push(d);
    }
  }
  return out;
}
function checkRange(date, end) {
  if (!date) return null;
  if (!end || end === date) return null;
  if (end < date) fail(400, '終了日は開始日より後の日付にしてください');
  if (end > addDays(date, MAX_DAYS - 1)) fail(400, `開催期間は最大${MAX_DAYS}日までです`);
  return end;
}

// ---------- 書き込み ----------
// 大きな大会（300試合など）でも確実に保存できるよう、100件ずつに分けて実行する
async function batchAll(db, stmts, size = 100) {
  for (let i = 0; i < stmts.length; i += size) await db.batch(stmts.slice(i, i + size));
}

// ---------- 管理者（全体管理者・地域管理者） ----------
// 全体管理者は環境変数のパスワードでログインする（ID は ADMIN_ID、既定は admin）
const ROOT = { id: 'root', role: 'super', name: '全体管理者', region: '', login_id: 'admin' };
async function currentUser(req, env, db) {
  const a = await readAdmin(req, env);
  if (!a) return null;
  if (a.uid === 'root') return { ...ROOT, login_id: env.ADMIN_ID || 'admin' };
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(a.uid).first();
  if (!u || !u.active || u.session_ver !== a.ver) return null;
  const me = { id: u.id, role: u.role, name: u.name, region: u.region || '', login_id: u.login_id, plan: u.plan || null };
  if (u.login_id === DEMO_LOGIN) me.demo = true; // デモの運営モード（見るだけ。変更は受け付けない）
  if (u.role === 'scorer' || u.role === 'operator') {
    // スコア管理者・大会運営者：発行した管理者が停止・削除されていたら使えない
    let parentRole = 'super';
    if (u.parent_id && u.parent_id !== 'root') {
      const p = await db.prepare('SELECT role, active, region, name, plan FROM users WHERE id = ?').bind(u.parent_id).first();
      if (!p || !p.active) return null;
      parentRole = p.role;
      me.region = p.region || '';
      me.parentName = p.name;
      me.plan = p.role === 'region' ? p.plan || null : null; // 発行した団体のプラン（契約終了なら閲覧のみ）
    } else me.parentName = '全体管理者';
    me.parent_id = u.parent_id || 'root';
    me.parentRole = parentRole;
    try { me.scope = JSON.parse(u.scope || '[]'); } catch { me.scope = []; }
  }
  return me;
}
const isSuper = (user) => user && user.role === 'super';
// ---------- 販売用：料金プランの上限（EDITION=sales のときだけ。全体管理者は対象外） ----------
const PLANS = {
  free: { label: '無料プラン', tournaments: 1, teams: 10 },
  paid: { label: '有料プラン', tournaments: 20, teams: null }, // チーム数は通常の上限まで
  invited: { label: '招待プラン', tournaments: 20, teams: null }, // 招待リンクで登録：有料プランと同じ内容を無料で
  ended: { label: 'ご契約終了（閲覧のみ）', tournaments: 0, teams: 0 },
};
const planKey = (env, user) => (env.EDITION !== 'sales' || !user || isSuper(user) ? null : ['paid', 'invited', 'ended'].includes(user.plan) ? user.plan : 'free');
const ENDED_MSG = 'ご契約が終了しているため、閲覧だけできます。続けて使う場合は、有料プランをお申し込みください';
// 大会を1つ増やせるか（replacing：作成と同時に削除する元の大会。無料プランの「コピーして次の大会へ」）
async function mustTournamentRoom(env, db, user, replacing = null) {
  if (isSales(env) && isSuper(user)) fail(403, 'システム管理者は大会を作成しません（大会は各団体が作成します）');
  const k = planKey(env, user);
  if (!k) return;
  if (k === 'ended') fail(402, ENDED_MSG, { code: 'plan_ended' });
  const r = replacing
    ? await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE owner_id = ? AND id != ?').bind(user.id, replacing).first()
    : await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE owner_id = ?').bind(user.id).first();
  if (r.n + 1 > PLANS[k].tournaments) {
    fail(402, k === 'free'
      ? '無料プランで作れる大会は1つまでです。次の大会は「この大会をコピー」で作れます（コピー後、元の大会は削除されます）。今の大会を削除して新しく作ることもできます'
      : `有料プランで作れる大会は${PLANS[k].tournaments}個までです。使い終わった大会を削除してから作成してください`, { code: 'plan_limit', what: 'tournaments', plan: k });
  }
}
// チームを adding 件増やせるか（1つの大会＝1カテゴリあたり）
function mustTeamRoom(env, user, current, adding) {
  const k = planKey(env, user);
  if (!k || !PLANS[k].teams) return;
  if (current + adding > PLANS[k].teams) {
    fail(402, `無料プランで登録できるチームは、1つの大会で${PLANS[k].teams}チームまでです（いま${current}チーム）。有料プランにすると、チーム数の上限が増えます`, { code: 'plan_limit', what: 'teams', plan: k });
  }
}
// 販売用は「1つの大会＝1カテゴリ」
const STAFF_LIMIT = { operator: 5, scorer: 10 }; // 販売用：団体ごとに発行できる大会運営者・スコア管理者の数
const CAT_MSG = '1つの大会に作れるカテゴリ（学年）は1つです。別のカテゴリは、別の大会として作成してください';
async function planSummary(env, db, user) {
  const k = planKey(env, user);
  if (!k || user.role !== 'region') return null;
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE owner_id = ?').bind(user.id).first()).n;
  const u = await db.prepare('SELECT stripe_customer_id, sub_status, period_end, cancel_at FROM users WHERE id = ?').bind(user.id).first();
  return { key: k, label: PLANS[k].label, tournaments: n, maxTournaments: PLANS[k].tournaments, maxTeams: PLANS[k].teams,
    billing: billingReady(env), portal: billingReady(env) && !!(u && u.stripe_customer_id), status: u ? u.sub_status : null, periodEnd: u ? u.period_end : null, cancelAt: u ? u.cancel_at : null };
}
// 運営管理者が使える管理者用の操作（忘れ物の登録・変更・削除）。大会の設定・組み合わせ・日程は変更できない
const OPERATOR_ADMIN = [['POST', /^\/api\/admin\/tournaments\/[^/]+\/lost$/],
  // お知らせ・閉会の確認・LINEの定型文
  ['POST', /^\/api\/admin\/tournaments\/[^/]+\/notices$/], ['PATCH', /^\/api\/admin\/notices\/[^/]+$/], ['DELETE', /^\/api\/admin\/notices\/[^/]+$/],
  ['GET', /^\/api\/admin\/tournaments\/[^/]+\/closing$/], ['PATCH', /^\/api\/admin\/tournaments\/[^/]+\/closing\/[^/]+$/],
  // 写真販売（MUGEN PHOTO）用の書き出し：当日、トーナメントの試合ができたあとに本部で書き出せるように（読み取りだけ）
  ['GET', /^\/api\/admin\/tournaments\/[^/]+\/photo-export$/],
  ['GET', /^\/api\/admin\/msg-templates$/], ['POST', /^\/api\/admin\/msg-templates$/], ['PATCH', /^\/api\/admin\/msg-templates\/[^/]+$/], ['DELETE', /^\/api\/admin\/msg-templates\/[^/]+$/], ['PATCH', /^\/api\/admin\/lost\/[^/]+$/], ['DELETE', /^\/api\/admin\/lost\/[^/]+$/],
  // 当日の運営：大会の画面の表示、時間の調整・元に戻す、時間をずらす、組み合わせ・左右の入れ替え、節の番号、チームの棄権
  ['GET', /^\/api\/admin\/tournaments\/[^/]+$/], ['GET', /^\/api\/admin\/categories\/[^/]+\/retime\/history$/],
  ['POST', /^\/api\/admin\/categories\/[^/]+\/(retime|retime\/undo|delay|move|renumber|withdraw|tm|events)$/], ['POST', /^\/api\/admin\/matches\/[^/]+\/(flip|tm-opponent)$/],
  // 試合ごとの結果報告のリンク（発行・一覧・取り消し）
  ['POST', /^\/api\/admin\/matches\/[^/]+\/report-link$/],
  // 審判用リンク（LINEで報告）：リンクの表示・発行、参加した人の許可（本部の許可の有無は管理者だけ。ルートの中で止める）
  ['GET', /^\/api\/admin\/tournaments\/[^/]+\/team-report$/], ['POST', /^\/api\/admin\/tournaments\/[^/]+\/team-report$/], ['POST', /^\/api\/admin\/team-reporters\/[^/]+$/],
  // 参加費・領収書（受領の登録・領収書の発行・取消・再発行）。金額の既定・発行元の設定は管理者だけ
  ['GET', /^\/api\/admin\/tournaments\/[^/]+\/fees$/], ['PATCH', /^\/api\/admin\/tournaments\/[^/]+\/fees\/[^/]+$/],
  ['POST', /^\/api\/admin\/tournaments\/[^/]+\/receipts$/], ['POST', /^\/api\/admin\/receipts\/[^/]+\/(void|reissue)$/], ['GET', /^\/api\/admin\/tournaments\/[^/]+\/report-links$/], ['POST', /^\/api\/admin\/report-links\/[^/]+\/revoke$/],
  // 当日のチームの入れ替え（候補の一覧・入れ替え・元に戻す）
  ['GET', /^\/api\/admin\/tournaments\/[^/]+\/swap-masters$/], ['POST', /^\/api\/admin\/teams\/[^/]+\/swap$/], ['POST', /^\/api\/admin\/team-swaps\/[^/]+\/undo$/]];
// 大会を操作できるか：全体管理者はすべて、地域管理者は自分が作った大会だけ（所有者の無い既存の大会は全体管理者のもの）
const canAccess = (user, t) => {
  if (!user || isSuper(user)) return true;
  if (user.role === 'scorer' || user.role === 'operator') {
    // スコア管理者・大会運営者：発行した管理者が見られる大会のうち、担当に選ばれた大会（未指定ならすべて）
    // 担当の大会を選んであるときは、その大会だけ（担当に入れられるのは、保存した管理者が操作できる大会だけなので、
    // 全体管理者が地域管理者の発行したアカウントに全体管理者の大会を割り当てた場合も開ける）
    if (user.scope && user.scope.length) return user.scope.includes(t.id);
    return user.parentRole === 'super' || !!(t.owner_id && t.owner_id === user.parent_id);
  }
  return !!(t.owner_id && t.owner_id === user.id);
};
const mustSuper = (user) => { if (!isSuper(user)) fail(403, '全体管理者だけが使える機能です'); };
// テンプレート・プリセット：自分のもの＋共通（全体管理者が作ったもの）を使える。変更は作成者と全体管理者だけ
const ownerOf = (user) => (isSuper(user) ? 'root' : user.id); // 全体管理者が作ったものは「共通」
const sharedOwner = (o) => !o || o === 'root';
const canEditOwned = (user, owner) => isSuper(user) || owner === user.id;

// ---------- スコア管理者（結果の承認だけを行うアカウント） ----------

// 発行した管理者として、担当大会の指定が正しいか（自分が見られる大会だけ）
// 削除された大会が担当に残っていても保存できるように、もう無い大会は外す（すべて外れて空になるときは「すべての大会」に広がらないよう止める）
// prev：今の担当。ほかの管理者（全体管理者など）が割り当てた、自分では見られない大会はそのまま残す
async function checkScope(db, user, ids, prev = []) {
  const asked = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  const list = [];
  for (const id of asked) {
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
    if (!t) continue;
    if (!canAccess(user, t) && !prev.includes(id)) fail(404, '大会が見つかりません');
    list.push(id);
  }
  if (asked.length && !list.length) fail(400, '担当する大会を選んでください（削除された大会は選べません）');
  return list;
}
const isStaffRole = (role) => role === 'scorer' || role === 'operator'; // スコア管理者・大会運営者
const canManageScorer = (user, sc) => sc && isStaffRole(sc.role) && (isSuper(user) || sc.parent_id === user.id);

// ---------- 読み込み ----------

// 順位決定戦の名前は、試合が持っている「決まる順位（place_w）」に合わせて表示する。
// 以前に作った日程では、下位トーナメントの試合が「3位決定戦」のようにトーナメントの中の順位で名付けられているため（データは書き換えない）
function placeLabel(r) {
  if (r.stage !== 'knockout' || r.place_w == null || typeof r.label !== 'string') return r.label;
  const m = r.label.match(/(\d+)位決定戦/);
  if (m && Number(m[1]) !== r.place_w) return r.label.replace(/\d+位決定戦/, `${r.place_w}位決定戦`);
  if (r.place_w > 1 && /決勝$/.test(r.label) && !/準決勝$|準々決勝$/.test(r.label)) return `${r.label}（${r.place_w}位決定戦）`;
  return r.label;
}
// 以前に作った日程では、下位トーナメントの「5〜8位 準決勝」がトーナメントの中の順位で名付けられている。
// 勝者が進む先の順位決定戦（place_w）から大会全体の順位を求めて、表示だけ「21〜24位 準決勝」に直す（データは書き換えない）
function rangeLabels(matches) {
  const byRef = {};
  for (const m of matches) for (const r of [m.home_ref, m.away_ref]) if (r && r.m && (r.t === 'win' || r.t === 'lose')) (byRef[r.m] = byRef[r.m] || []).push(m);
  const minPlace = (code, seen = new Set()) => {
    if (seen.has(code)) return Infinity; seen.add(code);
    let best = Infinity;
    for (const n of byRef[code] || []) best = Math.min(best, n.place_w ?? Infinity, n.code ? minPlace(n.code, seen) : Infinity);
    return best;
  };
  return matches.map((m) => {
    if (m.stage !== 'knockout' || !m.code || typeof m.label !== 'string') return m;
    const k = m.label.match(/(\d+)〜(\d+)位 /);
    if (!k) return m;
    const top = minPlace(m.code);
    if (!Number.isFinite(top) || top === Number(k[1])) return m;
    return { ...m, label: m.label.replace(k[0], `${top}〜${top + Number(k[2]) - Number(k[1])}位 `) };
  });
}
function pairLabels(matches) {
  const count = {};
  for (const m of matches) if (m.stage === 'knockout') count[m.group_label || ''] = (count[m.group_label || ''] || 0) + 1;
  return matches.map((m) => {
    if (m.stage !== 'knockout' || typeof m.label !== 'string' || !(m.place_w > 1) || m.place_l !== m.place_w + 1) return m;
    if (m.place_w === 3 && /^(.* )?3位決定戦$/.test(m.label)) return m; // おなじみの「3位決定戦」はそのまま
    const pair = `${m.place_w}位・${m.place_l}位決定戦`;
    if (count[m.group_label || ''] === 1) return { ...m, label: pair };
    const nl = /決勝（\d+位決定戦）$/.test(m.label) ? m.label.replace(/決勝（\d+位決定戦）$/, pair) : m.label.replace(/\d+位決定戦$/, pair);
    return nl === m.label ? m : { ...m, label: nl };
  });
}
function parseMatch(r) {
  return { ...r, label: placeLabel(r), home_ref: r.home_ref ? JSON.parse(r.home_ref) : null, away_ref: r.away_ref ? JSON.parse(r.away_ref) : null };
}

async function getTournament(db, id, user) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t || !canAccess(user, t)) fail(404, '大会が見つかりません');
  return t;
}

// 共有：地域管理者は、全体管理者から共有された大会を「閲覧とコピー」だけできる
const sharedWith = (t) => { try { return JSON.parse(t.shared_with || 'null'); } catch { return null; } };
const isSharedTo = (user, t) => {
  if (!user || user.role !== 'region') return false;
  const s = sharedWith(t);
  return s === 'all' || (Array.isArray(s) && s.includes(user.id));
};
// 閲覧用の取得（自分の大会に加えて、共有された大会も。共有された大会には readonly を付ける）
async function getTournamentForRead(db, id, user) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
  if (!t) fail(404, '大会が見つかりません');
  if (canAccess(user, t)) return { ...t, readonly: false };
  if (isSharedTo(user, t)) return { ...t, readonly: true };
  fail(404, '大会が見つかりません');
}

async function getTournamentBySlug(db, slug) {
  const t = await db.prepare('SELECT * FROM tournaments WHERE slug = ?').bind(slug).first();
  if (!t) fail(404, '大会が見つかりません');
  return t;
}

// 20秒ごとの更新確認用。ロゴなどの大きな列を読まない
async function getTournamentHead(db, slug) {
  const t = await db.prepare('SELECT id, slug, status, rev, pub_rev, pin_version FROM tournaments WHERE slug = ?').bind(slug).first();
  if (!t) fail(404, '大会が見つかりません');
  return t;
}

async function getCategory(db, id, user) {
  const c = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first();
  if (!c) fail(404, 'カテゴリが見つかりません');
  if (user) await getTournament(db, c.tournament_id, user);
  c.config = normalizeConfig(JSON.parse(c.config));
  return c;
}

async function loadCategoryData(db, cid) {
  const [teams, matches] = await Promise.all([
    db.prepare('SELECT * FROM teams WHERE category_id = ? ORDER BY sort, name').bind(cid).all(),
    db.prepare('SELECT * FROM matches WHERE category_id = ? ORDER BY start_min, court').bind(cid).all(),
  ]);
  return { teams: teams.results, matches: pairLabels(rangeLabels(matches.results.map(parseMatch))) };
}

// 都道府県の表示：大会の設定で「出さない」にしていなければ、チーム名のあとに（静岡）のように付ける。
// 都道府県を別の項目で持っているチームだけが対象（これまでの「名前（静岡）」で登録したチームは、そのまま表示される）
const prefShown = (t) => readSettings(t).teamPref !== 'hide';
// これまでの「ファンスナール（静岡）」のように名前に書いたチームも、表示のときだけ名前と都道府県に分けて扱う（保存しているデータは変えない）。
// 「出す」のときは元の名前のまま、「出さない」のときはかっこの部分を外して表示する
const withPref = (teams, show) => teams.map((x) => {
  if (x.prefecture) return { ...x, base_name: x.name, name: show ? `${x.name}（${x.prefecture}）` : x.name };
  const p = splitPref(x.name);
  if (!p.pref) return { ...x, base_name: x.name };
  return { ...x, base_name: p.name, prefecture: p.pref, pref_in_name: true, name: show ? x.name : p.name };
});

async function loadFull(db, t) {
  const cats = (await db.prepare('SELECT * FROM categories WHERE tournament_id = ? ORDER BY sort, created_at').bind(t.id).all()).results;
  const out = [];
  const show = prefShown(t);
  for (const c of cats) {
    c.config = normalizeConfig(JSON.parse(c.config));
    const raw = await loadCategoryData(db, c.id);
    const matches = raw.matches;
    const teams = withPref(raw.teams, show);
    const ev = evaluateCategory(c.config, teams, matches);
    out.push({ id: c.id, name: c.name, sort: c.sort, config: c.config, teams, matches, standings: ev.standings, finalRanking: ev.finalRanking, events: eventsOf(readSettings(t), c.id) });
  }
  return out;
}

// 大会の版を上げる。pub = false のとき（関係者の仮登録など保護者に見えない変更）は、閲覧ページ向けの版は上げない
async function bump(db, tid, pub = true) {
  OPEN_LIST.at = 0; // 一般公開の大会一覧も作り直す
  await db.prepare('UPDATE tournaments SET rev = rev + 1, pub_rev = pub_rev + ?, updated_at = ? WHERE id = ?').bind(pub ? 1 : 0, now(), tid).run();
}

// 予選・トーナメントの結果から、まだ始まっていない試合のチームを差し替える
async function syncKnockout(db, cat) {
  for (let i = 0; i < 6; i++) {
    await syncKnockoutOnce(db, cat);
    // 棄権したチームがトーナメントの試合に入ったら、相手の不戦勝にする（続きの試合も決まるので繰り返す）
    const t = await db.prepare('SELECT settings FROM tournaments WHERE id = ?').bind(cat.tournament_id).first();
    const list = t ? withdrawnOf(readSettings(t), cat.id) : [];
    if (!list.length) return;
    const { teams, matches } = await loadCategoryData(db, cat.id);
    const plan = forfeitPlan(cat, matches, list, null);
    if (!plan.length) return;
    const names = Object.fromEntries(teams.map((x) => [x.id, x.name]));
    await batchAll(db, plan.map((x) => forfeitStmt(db, x, `棄権（${names[x.team] || ''}）`)));
  }
}
async function syncKnockoutOnce(db, cat) {
  const { teams, matches } = await loadCategoryData(db, cat.id);
  const ev = evaluateCategory(cat.config, teams, matches);
  const stmts = ev.updates.map((u) =>
    db.prepare('UPDATE matches SET home_team_id = ?, away_team_id = ? WHERE id = ?').bind(u.home_team_id, u.away_team_id, u.id));
  const conflict = new Set(ev.conflicts);
  for (const m of matches.filter((x) => x.stage === 'knockout')) {
    const flag = conflict.has(m.id) ? 1 : 0;
    if (flag !== m.ref_conflict) stmts.push(db.prepare('UPDATE matches SET ref_conflict = ? WHERE id = ?').bind(flag, m.id));
  }
  if (stmts.length) await batchAll(db, stmts);
}

// ---------- スポンサー ----------

const MAX_BANNER = 700_000;
function checkBanner(v) {
  if (typeof v !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(v)) fail(400, 'バナーは PNG・JPEG・WebP の画像を選んでください');
  if (v.length > MAX_BANNER) fail(400, 'バナーの画像が大きすぎます');
  return v;
}
function checkUrl(v) {
  const u = String(v || '').trim();
  if (u.length > 500) fail(400, 'リンク先のURLが長すぎます');
  if (!/^https?:\/\/[^\s]+$/i.test(u)) fail(400, 'リンク先は https:// から始まるURLを入力してください');
  return u;
}
const jstDay = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const sponsorImg = (sp) => `/img/s/${sp.id}?v=${encodeURIComponent(sp.updated_at)}`;

async function listSponsors(db, tid, withStats = false) {
  const rows = (await db.prepare('SELECT id, tournament_id, name, url, sort, active, created_at, updated_at FROM sponsors WHERE tournament_id = ? ORDER BY sort, created_at').bind(tid).all()).results;
  if (!withStats || !rows.length) return rows.map((r) => ({ ...r, img: sponsorImg(r) }));
  const today = jstDay();
  const stats = (await db.prepare(`SELECT sponsor_id, SUM(count) AS total, SUM(CASE WHEN day = ? THEN count ELSE 0 END) AS today
      FROM sponsor_clicks WHERE sponsor_id IN (SELECT id FROM sponsors WHERE tournament_id = ?) GROUP BY sponsor_id`).bind(today, tid).all()).results;
  const by = Object.fromEntries(stats.map((x) => [x.sponsor_id, x]));
  return rows.map((r) => ({ ...r, img: sponsorImg(r), clicks: by[r.id] ? by[r.id].total : 0, clicksToday: by[r.id] ? by[r.id].today : 0 }));
}
const publicSponsors = (list) => list.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, img: x.img }));

// /go/:id … クリック数を数えてからスポンサーのサイトへ移動する
async function sponsorRedirect(req, db, id) {
  const sp = await db.prepare('SELECT id, url FROM sponsors WHERE id = ?').bind(id).first();
  if (!sp) return new Response('見つかりません', { status: 404 });
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  // 同じ人の短時間の連打は1回に数える
  const rl = await rateLimit(db, `click:${id}:${ip}`, 1, 30);
  if (rl.ok) {
    await db.prepare('INSERT INTO sponsor_clicks (sponsor_id, day, count) VALUES (?, ?, 1) ON CONFLICT(sponsor_id, day) DO UPDATE SET count = count + 1').bind(id, jstDay()).run();
  }
  return new Response(null, { status: 302, headers: { Location: sp.url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'origin' } });
}

// /img/s/:id … バナー画像、/img/t/:id … 大会ロゴ、/img/team/:id … チームロゴ（ページのデータとは別に配信し、長くキャッシュする）
async function sponsorImage(db, id, kind = 's') {
  if (kind === 'seal') {
    const r = await db.prepare('SELECT data FROM seals WHERE hash = ?').bind(id).first();
    return r ? sponsorImageFromData(r.data) : new Response('見つかりません', { status: 404 });
  }
  const q = kind === 's' ? 'SELECT image FROM sponsors WHERE id = ?'
    : kind === 'l' ? 'SELECT image FROM lost_items WHERE id = ?'
    : kind === 'n' ? 'SELECT image FROM notices WHERE id = ?'
    : kind === 'a' ? 'SELECT image FROM assets WHERE id = ?'
    : kind === 't' ? 'SELECT logo AS image FROM tournaments WHERE id = ? AND show_logo = 1 AND status != \'draft\''
      : 'SELECT t.logo AS image FROM teams t JOIN categories c ON c.id = t.category_id JOIN tournaments x ON x.id = c.tournament_id WHERE t.id = ? AND x.show_logo = 1 AND x.status != \'draft\'';
  const sp = await db.prepare(q).bind(id).first();
  if (!sp || !sp.image) return new Response('見つかりません', { status: 404 });
  return sponsorImageFromData(sp.image);
}
function sponsorImageFromData(image) {
  const m = image.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) return new Response('画像が正しくありません', { status: 500 });
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // SVG は画像としてのみ表示させ、直接開いてもスクリプトが動かないようにする
  return new Response(bytes, { headers: { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
}

// ---------- 大会の設定（要項・駐車券）と忘れ物 ----------

const readSettings = (t) => { try { return JSON.parse(t.settings || '{}') || {}; } catch { return {}; } };
async function listLost(db, tid, all = false) {
  const rows = (await db.prepare(`SELECT id, note, status, created_at, updated_at, image IS NOT NULL AS has_image FROM lost_items WHERE tournament_id = ?${all ? '' : " AND status = 'open'"} ORDER BY created_at DESC`).bind(tid).all()).results;
  return rows.map((r) => ({ id: r.id, note: r.note, status: r.status, created_at: r.created_at, img: r.has_image ? `/img/l/${r.id}?v=${encodeURIComponent(r.updated_at)}` : null }));
}
async function listNotices(db, tid, all = false) {
  const rows = (await db.prepare(`SELECT id, text, status, sort, updated_at, image IS NOT NULL AS has_image FROM notices WHERE tournament_id = ?${all ? '' : " AND status = 'on'"} ORDER BY sort, created_at`).bind(tid).all()).results;
  return rows.map((r) => ({ id: r.id, text: r.text, status: r.status, img: r.has_image ? `/img/n/${r.id}?v=${encodeURIComponent(r.updated_at)}` : null }));
}
function publicParking(settings) {
  const p = settings.parking || {};
  if (!p.enabled) return null;
  return { title: p.title || '駐車証', place: p.place || '', note: p.note || '', perTeam: Math.max(1, Math.min(10, Number(p.perTeam) || 1)), valid: p.valid || '' };
}

// 画像（要項の添付・プリセット用）をコピーする。旧ID → 新ID の対応を返す
async function copyAssets(db, ids, owner) {
  const map = {};
  for (const id of [...new Set(ids)].filter(Boolean)) {
    const a = await db.prepare('SELECT image FROM assets WHERE id = ?').bind(id).first();
    if (!a) continue;
    const nid = uid();
    await db.prepare('INSERT INTO assets (id, owner, image, created_at) VALUES (?, ?, ?, ?)').bind(nid, owner, a.image, now()).run();
    map[id] = nid;
  }
  return map;
}
const outlineImageIds = (o) => ((o && o.sections) || []).flatMap((x) => (x.images || []).map((i) => i.id));
const remapOutline = (o, map) => ({ ...o, sections: ((o && o.sections) || []).map((x) => ({ ...x, images: (x.images || []).filter((i) => map[i.id]).map((i) => ({ ...i, id: map[i.id] })) })) });

// ---------- 公開用の整形 ----------

// 画像の内容が変わったら URL も変わるよう、短い目印を付ける（全体を計算すると重いので長さと末尾から作る）
function imgVersion(dataUrl) {
  let x = dataUrl.length;
  const tail = dataUrl.slice(-64);
  for (let i = 0; i < tail.length; i++) x = (x * 31 + tail.charCodeAt(i)) >>> 0;
  return x.toString(36);
}
const logoUrl = (kind, id, dataUrl) => (dataUrl ? `/img/${kind}/${id}?v=${imgVersion(dataUrl)}` : null);

// 大会の作り方：'simple'（かんたん：参加費・領収書・SNS画像・忘れ物・一般公開を使わない）か 'full'（多機能）。
// 設定に無い（これまでの大会）は多機能
const modeOf = (settings) => (settings && settings.mode === 'simple' ? 'simple' : 'full');

function publicTournament(t, withPin = false) {
  const st = readSettings(t);
  const o = { id: t.id, slug: t.slug, name: t.name, date: t.date, end_date: t.end_date || null, venue: t.venue, venueZip: st.venueZip || null, venueAddress: st.venueAddress || null,
    logo: t.show_logo ? logoUrl('t', t.id, t.logo) : null, show_logo: t.show_logo, status: t.status, rev: t.rev, mode: modeOf(st) };
  if (withPin) Object.assign(o, { logo: t.logo, pin: t.pin });
  return o;
}

function maskMatch(m, level) {
  // level: 'public' は確定のみスコアを出す、'relative' は仮登録も出す
  const base = {
    id: m.id, stage: m.stage, group_label: m.group_label, round: m.round, code: m.code, label: m.label,
    slot: m.slot, court: m.court, start_min: m.start_min, session: m.session,
    home_team_id: m.home_team_id, away_team_id: m.away_team_id, home_ref: m.home_ref, away_ref: m.away_ref,
    place_w: m.place_w, place_l: m.place_l, status: m.status, time_changed: m.time_changed, corrected: m.corrected,
  };
  const showScore = m.status === 'confirmed' || (level === 'relative' && m.status === 'provisional');
  if (showScore) Object.assign(base, { home_score: m.home_score, away_score: m.away_score, home_pk: m.home_pk, away_pk: m.away_pk, forfeit: m.forfeit });
  if (level === 'relative') Object.assign(base, { updated_by: m.updated_by, updated_at: m.updated_at, version: m.version });
  return base;
}

function stripConfig(cfg) {
  const { grouping, lottery, ...rest } = cfg;
  return rest;
}

// 閲覧ページに出す大会要項（作成されていなければ null。主催者だけのメモなどは無いので、そのまま表示用に整える）
function publicOutline(o) {
  if (!o || typeof o !== 'object') return null;
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  return {
    title: str(o.title, 120), subtitle: str(o.subtitle, 120), catch: str(o.catch, 200),
    info: (Array.isArray(o.info) ? o.info : []).slice(0, 30).map((r) => ({ label: str(r.label, 40), value: str(r.value, 1000), auto: str(r.auto, 20) })),
    sections: (Array.isArray(o.sections) ? o.sections : []).slice(0, 40).map((x) => ({ title: str(x.title, 80), auto: str(x.auto, 20), body: str(x.body, 6000),
      images: (Array.isArray(x.images) ? x.images : []).slice(0, 10).map((i) => ({ id: str(i.id, 64), caption: str(i.caption || i.name, 120) })).filter((i) => /^[\w-]+$/.test(i.id)) })),
  };
}

const okOpenChat = (u) => typeof u === 'string' && u.length <= 300 && /^https:\/\/(line\.me|lin\.ee)\/[\w\-./?=&%~#]+$/.test(u);

async function publicPayload(db, t, level) {
  const cats = await loadFull(db, t);
  const sponsors = publicSponsors(await listSponsors(db, t.id));
  const settings = readSettings(t);
  // 一般公開（クラブのサイトなど）：結果だけ。忘れ物・駐車券・要項・保護者用のURLは出さない。チームマスタの番号を付ける（写真の結び付け用）
  if (level === 'open') {
    const { slug, ...tour } = publicTournament(t);
    return {
      tournament: { ...tour, id: settings.publicSlug, sponsors, open: true,
        referee: ['one', 'halves', 'left'].includes((settings.referee || {}).mode) ? settings.referee.mode : 'none' },
      categories: cats.map((c) => ({
        ...c,
        config: stripConfig(c.config),
        teams: c.teams.map(({ id, name, base_name, short_name, logo, group_label, master_id }) => ({ id, name, base_name, short_name, logo: t.show_logo ? logoUrl('team', id, logo) : null, group_label, master_id: master_id || null })),
        matches: c.matches.map((m) => maskMatch(m, 'public')),
        tm_teams: tmOf(settings, c.id), tm_opp: tmOppOf(settings, c.matches), ...withdrawnRanks(c, withdrawnOf(settings, c.id)),
      })),
    };
  }
  return {
    tournament: { ...publicTournament(t), sponsors, lost: modeOf(settings) === 'simple' ? [] : await listLost(db, t.id), notices: await listNotices(db, t.id), parking: publicParking(settings), outline: publicOutline(settings.outline),
      openChat: okOpenChat(settings.openChat) ? settings.openChat : null,
      // 大会運営者・スコア管理者の画面（SNS画像）用：登録済みの写真
      ...(level === 'relative' ? { settings: { snsPhotos: settings.snsPhotos || {}, snsBg: settings.snsBg || {} } } : {}),
      referee: ['one', 'halves', 'left'].includes((settings.referee || {}).mode) ? settings.referee.mode : 'none' },
    categories: cats.map((c) => ({
      ...c,
      config: stripConfig(c.config),
      teams: c.teams.map(({ id, name, short_name, logo, group_label }) => ({ id, name, short_name, logo: t.show_logo ? logoUrl('team', id, logo) : null, group_label })),
      matches: c.matches.map((m) => maskMatch(m, level)),
      tm_teams: tmOf(settings, c.id), tm_opp: tmOppOf(settings, c.matches), ...withdrawnRanks(c, withdrawnOf(settings, c.id)),
    })),
  };
}

// ---------- 画面ファイルの配信 ----------

const JS = 'text/javascript; charset=utf-8';
// 版の番号：画面のファイルの内容から作る（アプリを更新すると変わる）。拠点ごとに一度だけ計算する
let BUILD_ID = null;
function buildId() {
  if (BUILD_ID) return BUILD_ID;
  let h = 0x811c9dc5;
  for (const [body] of Object.values(STATIC)) {
    const str = String(body);
    for (let i = 0; i < str.length; i += 7) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= str.length; h = Math.imul(h, 16777619) >>> 0;
  }
  BUILD_ID = h.toString(36);
  return BUILD_ID;
}
// 画面のファイルどうしの読み込み（import）にも版の番号を付ける
const versionImports = (src, build) => src.replace(/((?:from\s*|import\()\s*)(['"])\.\/((?:web-[\w-]+|icons)\.js)\2/g, (_, pre, q, f) => `${pre}${q}./${f}?v=${build}${q}`);

const STATIC = {
  '/app.css': [APP_CSS, 'text/css; charset=utf-8'],
  '/manifest.webmanifest': [MANIFEST, 'application/manifest+json; charset=utf-8'],
  '/web-app.js': [WEB_APP, JS],
  '/web-api.js': [WEB_API, JS],
  '/web-ui.js': [WEB_UI, JS],
  '/web-views.js': [WEB_VIEWS, JS],
  '/web-viewer.js': [WEB_VIEWER, JS],
  '/web-relative.js': [WEB_RELATIVE, JS],
  '/web-admin.js': [WEB_ADMIN, JS],
  '/web-print.js': [WEB_PRINT, JS],
  '/web-outline.js': [WEB_OUTLINE, JS],
  '/web-qr.js': [WEB_QR, JS],
  '/web-xlsx.js': [WEB_XLSX, JS],
  '/web-pamphlet.js': [WEB_PAMPHLET, JS],
  '/web-poster.js': [WEB_POSTER, JS],
  '/web-score.js': [WEB_SCORE, JS],
  '/web-teammaster.js': [WEB_TEAMMASTER, JS],
  '/web-report.js': [WEB_REPORT, JS],
  '/web-fee.js': [WEB_FEE, JS],
  '/web-ops.js': [WEB_OPS, JS],
  '/web-closing.js': [WEB_CLOSING, JS],
  '/web-help.js': [WEB_HELP, JS],
  '/web-events.js': [WEB_EVENTS, JS],
  '/web-logo.js': [WEB_LOGO, JS],
  '/web-logo-engine.js': [WEB_LOGO_ENGINE, JS],
};
// 外部のスクリプトや埋め込みを許さない（画面はすべて自前のファイルで動く）
const CSP = [
  "default-src 'self'", "script-src 'self' https://static.cloudflareinsights.com", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https://profile.line-scdn.net", 
  "connect-src 'self' https://cloudflareinsights.com", "font-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': CSP, 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// 画面のファイルは毎回サーバーに確認させる（ETag が同じなら 304 で本体は送らない）。
// 更新直後に新旧のファイルが混ざって画面が壊れるのを防ぐため。
const etags = {};
async function etagOf(path, body) {
  if (!etags[path]) {
    const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body));
    etags[path] = `"${[...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
  }
  return etags[path];
}

async function serveStatic(req, url, env = {}) {
  if (url.pathname === '/robots.txt') return new Response(robotsTxt(env, url), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  if (url.pathname === '/sitemap.xml') {
    if (!isSales(env)) return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    return new Response(sitemapXml(url), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  }
  // アイコン（ブックマーク・ホーム画面・タブ）。変わらないので長くキャッシュしてよい
  if (url.pathname === '/favicon.svg') return new Response(FAVICON_SVG, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
  const iconPath = url.pathname === '/favicon.ico' ? '/favicon-32.png' : url.pathname;
  if (ICONS[iconPath]) {
    const bin = Uint8Array.from(atob(ICONS[iconPath]), (c) => c.charCodeAt(0));
    return new Response(bin, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
  }
  if (/^\/INFINEX_manual_[a-z]+\.pdf$/.test(url.pathname)) {
    return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>マニュアルが見つかりません</title>
<body style="font-family:sans-serif;max-width:640px;margin:40px auto;padding:0 20px;line-height:1.8"><h1 style="font-size:20px">マニュアルのファイルが見つかりません</h1>
<p>マニュアル（PDF）が、まだサーバーに配置されていないようです。管理者の方は、次の2点を確認してください。</p>
<ol><li>GitHub のリポジトリに <b>manuals</b> フォルダがあり、その中に INFINEX_manual_〜.pdf の5つのファイルがあること</li>
<li><b>wrangler.jsonc</b> に <code>"assets": { "directory": "./manuals" },</code> の1行があること</li></ol>
<p>確認・修正の後、Cloudflare のデプロイが終わると開けるようになります。</p><p><a href="/admin">管理画面に戻る</a></p></body></html>`,
      { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS } });
  }
  const file = STATIC[url.pathname];
  let [body, type] = file || [INDEX_HTML, 'text/html; charset=utf-8'];
  const key = file ? url.pathname : '/index.html';
  // 画面のファイルには版の番号（全ファイルの内容から作る）を付けて配信する。
  // 番号つきのファイルは内容が変わらないので、ブラウザに1年間保存させる（2回目以降はサーバーに問い合わせない）
  const build = buildId();
  if (key === '/index.html') body = body.replace('href="/app.css"', `href="/app.css?v=${build}"`).replace('src="/web-app.js"', `src="/web-app.js?v=${build}"`);
  else if (/^\/web-[\w-]+\.js$/.test(key)) body = versionImports(body, build);
  const versioned = file && url.searchParams.get('v') === build;
  const etag = await etagOf(key, body);
  const headers = { 'Content-Type': type, 'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache', ETag: etag, ...SECURITY_HEADERS };
  // 一般公開のページ（/open）だけは、クラブのサイト（Wixなど）の中に埋め込めるようにし、Wixに保管した写真を表示できるようにする
  if (!file && /^\/open(\/|$)/.test(url.pathname)) {
    delete headers['X-Frame-Options'];
    headers['Content-Security-Policy'] = CSP.replace("frame-ancestors 'none'", 'frame-ancestors *').replace("img-src 'self' data: blob: https://profile.line-scdn.net", "img-src 'self' data: blob: https://static.wixstatic.com");
  }
  // 結果報告のページ（/rep）：LINE（LIFF）の部品を読み込み、LINEのアイコンを表示できるようにする
  if (!file && /^\/rep(\/|$)/.test(url.pathname)) {
    headers['Content-Security-Policy'] = CSP
      .replace("script-src 'self'", "script-src 'self' https://static.line-scdn.net")
      .replace("connect-src 'self'", "connect-src 'self' https://api.line.me https://liffsdk.line-scdn.net https://access.line.me https://liff.line.me")
      .replace("img-src 'self' data: blob: https://profile.line-scdn.net", "img-src 'self' data: blob: https://profile.line-scdn.net https://obs.line-scdn.net");
  }
  if (req.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  // それ以外の画面のURL（/admin, /t/..., /r/...）はすべて index.html を返し、画面側で振り分ける。
  // 画面にないURLは、表示は同じ（「ページが見つかりません」）のまま、検索エンジン向けに 404 を返す
  if (!file && !isAppPath(url.pathname)) return new Response(body, { status: 404, headers: { ...headers, 'Cache-Control': 'no-cache' } });
  return new Response(body, { headers });
}
// 画面（web-app.js の route）が受け持つURL
function isAppPath(pathname) {
  const p = pathname.replace(/\/+$/, '') || '/';
  return p === '/' || p === '/index.html' || /^\/admin(\/|$)/.test(p) || p === '/open' || /^\/open\/[a-z0-9]+$/.test(p)
    || /^\/rcpt\/[a-z0-9]{24}$/.test(p) || p === '/rep' || /^\/rep\/(team\/)?[a-z0-9]{24}$/.test(p) || /^\/[tr]\/[^/]+$/.test(p);
}
// 検索エンジン向け：販売用は紹介ページと規約だけを載せる（大会のページ・管理画面は載せない）。INFINITY版は載せない
function robotsTxt(env, url) {
  if (!isSales(env)) return 'User-agent: *\nDisallow: /\n';
  return `User-agent: *\nAllow: /$\nAllow: /lp/\nAllow: /legal\nAllow: /privacy\nAllow: /terms\nDisallow: /admin\nDisallow: /api/\nDisallow: /t/\nDisallow: /r/\nDisallow: /rep\nDisallow: /rcpt/\nDisallow: /open\nDisallow: /demo\nDisallow: /img/\n\nSitemap: https://${url.host}/sitemap.xml\n`;
}
// ===== 紹介ページの検索・AI向けの情報（販売用だけ） =====
// よくある質問は紹介ページのHTMLから読む（受付中かどうかで出し分けている文も合わせる）。ページと説明がずれないように
const htmlText = (x) => x.replace(/<br[^>]*>/g, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function lpFaq(html, open) {
  const out = [];
  const drop = open ? 'only-soon' : 'only-open';
  for (const m of html.matchAll(/<details(?: class="([^"]*)")?>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)) {
    if ((m[1] || '').split(/\s+/).includes(drop)) continue;
    const a = m[3].replace(new RegExp(`<(span|p|div)[^>]*class="[^"]*\\b${drop}\\b[^"]*"[^>]*>[\\s\\S]*?<\\/\\1>`, 'g'), '');
    const q = htmlText(m[2]), ans = htmlText(a);
    if (q && ans) out.push({ q, a: ans });
  }
  return out;
}
const LP_FEATURES = ['大会要項（PDF）の自動作成', '組み分け（抽選）と日程表・組合せ表の自動作成', '結果を入れるだけで勝ち点・順位表・トーナメント表を自動で更新', '当日の時間の調整（遅れ・雨天中断・翌日への移動）と1つ前に戻す', '保護者・チーム向けの速報ページ（アプリ・登録不要、URLとQRで共有）', '審判・コーチがLINEから結果を報告（本部が承認して公開）', '参加費の受付と領収書（インボイス・適格簡易請求書に対応）', '組合せ・日程表・トーナメント表・駐車券のPDF出力', '結果速報・順位表などのSNS画像（Instagram・X用）', 'チームマスタ（チーム名・都道府県・ロゴを次の大会で自動入力）', 'エキシビジョン・余興の時間枠と、空きコートのトレーニングマッチ'];
const LP_DESC = '少年サッカー大会の運営アプリ。要項づくり、組み分け、日程表、勝ち点・順位計算、トーナメント表、当日の結果速報、参加費と領収書までをひとつのアプリで。保護者はURLやQRを開くだけで日程・結果・順位を見られます。';
function lpJsonLd(host, open, faq) {
  const base = `https://${host}`;
  const app = {
    '@type': 'SoftwareApplication', '@id': `${base}/#app`, name: 'INFINEX', url: `${base}/`, image: `${base}/lp/m/og.png`,
    description: LP_DESC, inLanguage: 'ja', applicationCategory: 'BusinessApplication', applicationSubCategory: '少年サッカー大会の運営',
    operatingSystem: 'Web（iPhone・Android・パソコンのブラウザ）', featureList: LP_FEATURES, publisher: { '@id': `${base}/#org` },
  };
  if (open) {
    app.offers = [
      { '@type': 'Offer', name: '無料プラン', price: '0', priceCurrency: 'JPY', description: '大会1件（1カテゴリ）・1大会10チームまで。すべての機能を使えます。', url: `${base}/#pricing` },
      { '@type': 'Offer', name: '有料プラン', price: '1000', priceCurrency: 'JPY', description: '大会20件まで（カテゴリごとに1件）、チーム数の上限なし。月額・税込、毎月自動更新。', url: `${base}/#pricing`,
        priceSpecification: { '@type': 'UnitPriceSpecification', price: '1000', priceCurrency: 'JPY', unitText: '月', valueAddedTaxIncluded: true } },
    ];
  }
  const graph = [
    { '@type': 'Organization', '@id': `${base}/#org`, name: 'INFINEX', url: `${base}/`, logo: `${base}/apple-touch-icon.png` },
    { '@type': 'WebSite', '@id': `${base}/#site`, name: 'INFINEX', url: `${base}/`, inLanguage: 'ja', publisher: { '@id': `${base}/#org` } },
    app,
  ];
  if (faq.length) graph.push({ '@type': 'FAQPage', '@id': `${base}/#faq`, mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
}
// AI（ChatGPT・Perplexity など）に読んでもらうための説明（/llms.txt）
function llmsTxt(host, open, faq) {
  const base = `https://${host}`;
  return [
    '# INFINEX（少年サッカー大会の運営アプリ）', '', `> ${LP_DESC}`, '',
    '## 主な機能', ...LP_FEATURES.map((f) => `- ${f}`), '',
    '## 料金',
    ...(open ? ['- 無料プラン：0円。大会1件（1カテゴリ）・1大会10チームまで。すべての機能を使えます。', '- 有料プラン：月額1,000円（税込）、毎月自動更新。大会20件まで（カテゴリごとに1件）、チーム数の上限なし（最大26組・12面・4日間）。', '- 保護者・チームの方が料金を支払うことはありません。']
      : ['- 料金プランは近日公開予定です。保護者・チームの方が料金を支払うことはありません。']), '',
    '## よくある質問', ...faq.flatMap((f) => [`### ${f.q}`, f.a, '']),
    '## リンク', `- 紹介ページ: ${base}/`, `- 登録なしで触れるデモ: ${base}/#demo`, `- 料金: ${base}/#pricing`, `- 特定商取引法に基づく表記: ${base}/legal`, `- プライバシーポリシー: ${base}/privacy`, `- 利用規約: ${base}/terms`, '',
  ].join('\n');
}
const SITE_UPDATED = '2026-12-22'; // 紹介ページを直したら日付も更新する
function sitemapXml(url) {
  const pages = [['/', '1.0'], ['/legal', '0.3'], ['/privacy', '0.3'], ['/terms', '0.3']];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(([u, pr]) => `  <url><loc>https://${url.host}${u}</loc><lastmod>${SITE_UPDATED}</lastmod><priority>${pr}</priority></url>`).join('\n')}\n</urlset>\n`;
}

// ---------- ルーティング ----------

const routes = [];
const route = (method, pattern, handler, auth = null) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, auth });
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const go = url.pathname.match(/^\/go\/([\w-]+)$/);
    const img = url.pathname.match(/^\/img\/(s|t|team|l|n|a|seal)\/([\w-]+)$/);
    if (go || img) {
      try {
        await ensureSchema(env.DB);
        return go ? await sponsorRedirect(req, env.DB, go[1]) : await sponsorImage(env.DB, img[2], img[1]);
      } catch (e) {
        console.error(e);
        return new Response('エラーが発生しました', { status: 500 });
      }
    }
    // 販売用：トップページは紹介ページ（受付中なら、最初から料金表と「無料で始める」の表示で返す）
    if (url.pathname === '/' && env.EDITION === 'sales' && env.ASSETS && (req.method === 'GET' || req.method === 'HEAD')) {
      const r = await env.ASSETS.fetch(new Request(new URL('/lp/', url), req));
      if (r.ok) {
        const open = env.SIGNUP_OPEN === '1' || env.SIGNUP_OPEN === 'true';
        const raw = await r.text();
        const html = raw.replace('<html lang="ja" class="no-js">', `<html lang="ja" class="no-js${open ? ' is-open' : ''}">`)
          .replace('</head>', `${lpJsonLd(url.host, open, lpFaq(raw, open))}\n</head>`);
        return new Response(req.method === 'HEAD' ? null : html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
    }
    if (url.pathname === '/llms.txt' && env.EDITION === 'sales' && env.ASSETS) {
      const r = await env.ASSETS.fetch(new Request(new URL('/lp/', url)));
      const open = env.SIGNUP_OPEN === '1' || env.SIGNUP_OPEN === 'true';
      const raw = r.ok ? await r.text() : '';
      return new Response(llmsTxt(url.host, open, lpFaq(raw, open)), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
    }
    // 規約などのページ：よく使われる別の書き方（/legal/tokushoho、/tokushoho など）からも開けるようにする
    {
      const lp = url.pathname.replace(/\/+$/, '').toLowerCase();
      const alias = /^\/(legal\/.+|tokushoho|tokutei|commerce|sct|law)(\.html)?$/.test(lp) ? '/legal'
        : /^\/(privacy\/.+|privacy-policy|privacypolicy|policy)(\.html)?$/.test(lp) ? '/privacy'
        : /^\/(terms\/.+|terms-of-service|tos|kiyaku)(\.html)?$/.test(lp) ? '/terms' : null;
      if (alias && (req.method === 'GET' || req.method === 'HEAD')) return Response.redirect(new URL(alias, url).toString(), 301);
    }
    // デモ（販売用）：/demo は保護者向けのページ、/demo/op は運営モード（変更不可）
    if ((url.pathname === '/demo' || url.pathname === '/demo/op') && isSales(env) && req.method === 'GET') {
      try {
        await ensureSchema(env.DB);
        const d = await ensureDemo(env, env.DB);
        if (url.pathname === '/demo') return Response.redirect(new URL(`/t/${d.slug}`, url).toString(), 302);
        const hd = new Headers({ Location: `/admin/t/${d.id}`, 'Cache-Control': 'no-store' });
        // ログイン中の方がデモを開いたら、元のログインを取っておき、デモを終えたときに戻す
        const cur = await readAdmin(req, env);
        if (cur && cur.uid !== d.opId && getCookie(req, 'adm')) hd.append('Set-Cookie', cookie('admprev', getCookie(req, 'adm'), 30 * 86400));
        hd.append('Set-Cookie', await issueAdmin(env, d.opId, d.opVer, 6 * 3600));
        return new Response(null, { status: 302, headers: hd });
      } catch (e) {
        console.error(e);
        return new Response('デモを開けませんでした。時間をおいてもう一度お試しください', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    }
    // 紹介ページの「無料で始める」「ログイン」やメールのリンクから開いたときは、デモの運営モードを終える
    if (isSales(env) && req.method === 'GET' && /^\/admin\/?$/.test(url.pathname) && ['signup', 'start', 'login', 'invite'].some((k) => url.searchParams.has(k)) && getCookie(req, 'adm')) {
      try {
        await ensureSchema(env.DB);
        const sc = await leaveDemo(req, env, env.DB);
        if (sc) return withCookies(await serveStatic(req, url, env), sc);
      } catch (e) { console.error(e); }
    }
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, url, env);
    // チーム関係者向けの結果の登録（/api/rel/）は終了。データ（PINなど）は残し、操作だけを受け付けない
    if (url.pathname.startsWith('/api/rel/')) return json({ error: 'チーム関係者向けの結果の登録は終了しました。試合結果は大会本部で登録します。' }, 410);
    try {
      if (!env.SESSION_SECRET || !env.ADMIN_PASSWORD) fail(500, 'サーバーの初期設定が完了していません（ADMIN_PASSWORD と SESSION_SECRET を設定してください）');
      await ensureSchema(env.DB);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.get('Origin');
        if (origin && origin !== url.origin) fail(403, '別のサイトからの操作は受け付けません');
      }
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        let user = null;
        if (r.auth === 'admin' || r.auth === 'score') {
          user = await currentUser(req, env, env.DB);
          if (!user) fail(401, 'ログインしてください');
          if (r.auth === 'admin' && user.role === 'scorer') fail(403, 'スコア管理者は、結果の承認だけを行えます');
          if (r.auth === 'admin' && user.role === 'operator' && !OPERATOR_ADMIN.some(([mt, re]) => mt === req.method && re.test(url.pathname))) {
            fail(403, '大会運営者は、スコアの登録・修正、SNS画像の出力、忘れ物の登録だけを行えます');
          }
          // デモの運営モード：画面は運営者と同じ。変更はすべて止める（ログアウトだけできる）
          // （「確認する」だけの試し計算 dryRun は通す。何も保存されない）
          if (user.demo && req.method !== 'GET' && url.pathname !== '/api/admin/logout' && url.pathname !== '/api/help/ask') {
            const peek = await req.clone().json().catch(() => null);
            if (!(peek && peek.dryRun === true)) fail(403, DEMO_MSG, { code: 'demo' });
          }
          // 閲覧専用アカウント：全体管理者と同じ範囲を見られるが、変更は自分のパスワードだけ。アカウント情報は見せない
          if (user.role === 'viewer') {
            if (req.method !== 'GET' && url.pathname !== '/api/admin/password' && url.pathname !== '/api/help/ask') fail(403, '閲覧専用のアカウントでは変更できません');
            if (/^\/api\/admin\/(users|scorers)(\/|$)/.test(url.pathname)) fail(403, '閲覧専用のアカウントでは表示できません');
            user = { ...user, role: 'super', viewer: true };
          }
        }
        // 販売用：契約が終了した団体（とその大会運営者・スコア管理者）は閲覧だけ。大会の削除はできる
        if (user && req.method !== 'GET' && planKey(env, user) === 'ended' && !url.pathname.startsWith('/api/billing/') && !(req.method === 'DELETE' && /^\/api\/admin\/tournaments\/[^/]+$/.test(url.pathname))) {
          fail(402, ENDED_MSG, { code: 'plan_ended' });
        }
        return await r.handler({ req, env, db: env.DB, url, params, user });
      }
      fail(404, 'APIが見つかりません');
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error(e);
      return json({ error: 'サーバーでエラーが発生しました。時間をおいてもう一度お試しください' }, 500);
    }
  },
};

// ---------- 管理者: 認証 ----------

route('POST', '/api/admin/login', async ({ req, env, db }) => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const b = await body(req);
  const loginId = clip(b.login_id || (env.ADMIN_ID || 'admin'), 60).toLowerCase();
  // 通信元ごと・IDごとに試行回数を制限する
  for (const key of [`admin:${ip}`, `adminid:${loginId}`]) {
    const rl = await rateLimit(db, key, 10);
    if (!rl.ok) fail(429, `試行回数が上限に達しました。${Math.ceil(rl.retryAfter / 60)}分後にもう一度お試しください`);
  }
  const password = String(b.password || '');
  const ng = () => fail(401, 'IDまたはパスワードが違います');
  let cookieValue;
  if (loginId === (env.ADMIN_ID || 'admin').toLowerCase()) {
    if (!(await safeEqual(env.SESSION_SECRET, password, env.ADMIN_PASSWORD))) ng();
    cookieValue = await issueAdmin(env, 'root', 0);
  } else {
    const u = await db.prepare('SELECT * FROM users WHERE login_id = ?').bind(loginId).first();
    const ok = await verifyPassword(password, u);
    if (!ok || !u.active) ng();
    await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), u.id).run();
    cookieValue = await issueAdmin(env, u.id, u.session_ver);
  }
  await clearRateLimit(db, `admin:${ip}`);
  await clearRateLimit(db, `adminid:${loginId}`);
  return json({ ok: true }, 200, { 'Set-Cookie': cookieValue });
});

// ---------- 販売用：有料プラン（Stripe の月額。申し込みは Checkout、解約・カード変更はカスタマーポータル） ----------
// 大会運営専用の Stripe アカウントを使う。念のため、ほかのアプリの通知（metadata.app が違う）は処理しない
const STRIPE_APP = 'infinex-cup';
const billingReady = (env) => !!(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID);
const SUB_ENDED = ['canceled', 'unpaid', 'incomplete_expired'];
async function stripeApi(env, method, path, params) {
  const q = params ? new URLSearchParams(params).toString() : '';
  const r = await fetch(`https://api.stripe.com/v1${path}${method === 'GET' && q ? `?${q}` : ''}`, {
    method, headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'POST' ? q : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('stripe', r.status, j && j.error ? `${j.error.type} ${j.error.code || ''} ${String(j.error.message || '').replace(/\b(sk|rk)_(test|live)_\w+/g, '$1_$2_***')}` : '');
    fail(502, '支払いの画面を開けませんでした。時間をおいてもう一度お試しください');
  }
  return j;
}
const isoSec = (v) => (typeof v === 'number' && v > 0 ? new Date(v * 1000).toISOString() : null);
// 契約の状態を団体のアカウントに反映する（有効・支払い遅延中は有料、終了したら閲覧のみ）
async function applySubscription(db, uid, sub, deleted = false) {
  const status = deleted ? 'canceled' : String(sub.status || 'active');
  const periodEnd = isoSec(sub.current_period_end ?? (sub.items && sub.items.data && sub.items.data[0] ? sub.items.data[0].current_period_end : null));
  const cancelAt = isoSec(sub.cancel_at) || (sub.cancel_at_period_end ? periodEnd : null);
  const plan = SUB_ENDED.includes(status) ? 'ended' : ['active', 'trialing', 'past_due'].includes(status) ? 'paid' : null;
  const u = await db.prepare('SELECT plan, stripe_subscription_id FROM users WHERE id = ?').bind(uid).first();
  if (!u) return;
  // 古い契約の終了の通知で、新しい契約を上書きしない
  if (u.stripe_subscription_id && sub.id && u.stripe_subscription_id !== sub.id && SUB_ENDED.includes(status)) return;
  await db.prepare('UPDATE users SET plan = ?, stripe_subscription_id = ?, sub_status = ?, period_end = ?, cancel_at = ?, updated_at = ? WHERE id = ?')
    .bind(plan === null ? u.plan : plan, sub.id || u.stripe_subscription_id, status, periodEnd, SUB_ENDED.includes(status) ? null : cancelAt, now(), uid).run();
}

// 本番の鍵か（sk_live / rk_live）。テストで作った顧客は本番では使えないので、取り違えないようにする
const stripeLive = (env) => /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || '');
const sameStripeMode = (env, u) => (u.stripe_live === '1') === stripeLive(env);

// 有料プランの申し込み：Stripe の支払い画面（Checkout）の URL を返す
route('POST', '/api/billing/checkout', async ({ env, db, url, user }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  if (user.role !== 'region') fail(403, '有料プランは、団体の管理者が申し込めます');
  if (!billingReady(env)) fail(503, '有料プランの受付の準備中です。しばらくお待ちください');
  const rl = await rateLimit(db, `checkout:${user.id}`, 10, 3600);
  if (!rl.ok) fail(429, '操作の回数が上限に達しました。しばらくしてからお試しください');
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (u.plan === 'paid' && !SUB_ENDED.includes(u.sub_status || '')) fail(409, 'すでに有料プランをご利用中です');
  if (u.plan === 'invited') fail(409, '招待プラン（有料プランと同じ内容）をご利用中のため、お申し込みは不要です');
  const params = {
    mode: 'subscription',
    'line_items[0][price]': env.STRIPE_PRICE_ID,
    'line_items[0][quantity]': '1',
    success_url: `${url.origin}/admin?billing=done`,
    cancel_url: `${url.origin}/admin`,
    locale: 'ja',
    client_reference_id: u.id,
    'metadata[app]': STRIPE_APP,
    'metadata[uid]': u.id,
    'subscription_data[metadata][app]': STRIPE_APP,
    'subscription_data[metadata][uid]': u.id,
  };
  // 解約後の再開は同じ顧客で（支払いの履歴を1つにまとめる）
  if (u.stripe_customer_id && sameStripeMode(env, u)) params.customer = u.stripe_customer_id;
  else if (EMAIL_RE.test(u.login_id)) params.customer_email = u.login_id;
  const s = await stripeApi(env, 'POST', '/checkout/sessions', params);
  return json({ url: s.url });
}, 'admin');

// 契約・お支払い（解約・カードの変更・領収書）：Stripe のカスタマーポータル
route('POST', '/api/billing/portal', async ({ env, db, url, user }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  if (user.role !== 'region') fail(403, '団体の管理者だけが使えます');
  const u = await db.prepare('SELECT stripe_customer_id, stripe_live FROM users WHERE id = ?').bind(user.id).first();
  if (!billingReady(env) || !u || !u.stripe_customer_id) fail(409, 'お支払いの記録がありません');
  if (!sameStripeMode(env, u)) fail(409, 'お試し（テスト）のときのお支払いの記録のため、開けません');
  const s = await stripeApi(env, 'POST', '/billing_portal/sessions', { customer: u.stripe_customer_id, return_url: `${url.origin}/admin` });
  return json({ url: s.url });
}, 'admin');

// Stripe からの通知（支払い完了・契約の変更・解約）
async function verifyStripeSig(secret, payload, header) {
  let t = '';
  const v1 = [];
  for (const part of String(header || '').split(',')) {
    const [k, v] = part.split('=', 2);
    if (k === 't') t = v;
    if (k === 'v1' && v) v1.push(v);
  }
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(mac)].map((x) => x.toString(16).padStart(2, '0')).join('');
  for (const s of v1) if (await safeEqual(secret, s, hex)) return true;
  return false;
}
route('POST', '/api/stripe/webhook', async ({ req, env, db }) => {
  if (!isSales(env) || !env.STRIPE_WEBHOOK_SECRET) fail(503, 'not configured');
  const payload = await req.text();
  if (payload.length > 512000) fail(413, 'too large');
  if (!(await verifyStripeSig(env.STRIPE_WEBHOOK_SECRET, payload, req.headers.get('Stripe-Signature')))) fail(400, 'bad signature');
  const ev = JSON.parse(payload);
  if (await db.prepare('SELECT 1 FROM stripe_events WHERE id = ?').bind(ev.id).first()) return json({ ok: true, duplicate: true });
  const o = (ev.data && ev.data.object) || {};
  const meta = o.metadata || {};
  if (meta.app === STRIPE_APP) {
    if (ev.type === 'checkout.session.completed' && o.mode === 'subscription') {
      const uid = String(o.client_reference_id || meta.uid || '');
      const customer = typeof o.customer === 'string' ? o.customer : o.customer && o.customer.id;
      const subId = typeof o.subscription === 'string' ? o.subscription : o.subscription && o.subscription.id;
      if (uid && customer && await db.prepare('SELECT id FROM users WHERE id = ?').bind(uid).first()) {
        await db.prepare('UPDATE users SET stripe_customer_id = ?, stripe_subscription_id = ?, plan = ?, sub_status = ?, stripe_live = ?, updated_at = ? WHERE id = ?')
          .bind(customer, subId || null, 'paid', 'active', ev.livemode ? '1' : '0', now(), uid).run();
        if (subId && env.STRIPE_SECRET_KEY) {
          try { await applySubscription(db, uid, await stripeApi(env, 'GET', `/subscriptions/${encodeURIComponent(subId)}`)); } catch { /* 後の契約の通知で直る */ }
        }
      }
    } else if (ev.type && ev.type.startsWith('customer.subscription.')) {
      const customer = typeof o.customer === 'string' ? o.customer : o.customer && o.customer.id;
      const u = (meta.uid && await db.prepare('SELECT id FROM users WHERE id = ?').bind(meta.uid).first())
        || (customer && await db.prepare('SELECT id FROM users WHERE stripe_customer_id = ?').bind(customer).first());
      if (u) {
        if (customer) await db.prepare('UPDATE users SET stripe_customer_id = COALESCE(stripe_customer_id, ?), stripe_live = COALESCE(stripe_live, ?) WHERE id = ?').bind(customer, ev.livemode ? '1' : '0', u.id).run();
        await applySubscription(db, u.id, o, ev.type === 'customer.subscription.deleted');
      }
    }
  }
  await db.prepare('INSERT OR IGNORE INTO stripe_events (id, received_at) VALUES (?, ?)').bind(ev.id, now()).run();
  return json({ ok: true });
});

// ---------- 販売用：システム管理者の運営画面（登録状況・招待リンク） ----------
const mustSalesSuper = (env, user) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  if (!isSuper(user) || user.viewer) fail(403, 'システム管理者だけが使える機能です');
};
// 登録状況：プランごとの団体数、大会数、最近の登録
route('GET', '/api/admin/ops/summary', async ({ env, db, user }) => {
  mustSalesSuper(env, user);
  const plans = (await db.prepare("SELECT IFNULL(plan, 'free') AS plan, active, COUNT(*) AS n FROM users WHERE role = 'region' GROUP BY IFNULL(plan, 'free'), active").all()).results;
  const count = { free: 0, paid: 0, invited: 0, ended: 0, stopped: 0, total: 0 };
  for (const r of plans) { count.total += r.n; if (!r.active) count.stopped += r.n; else count[r.plan] = (count[r.plan] || 0) + r.n; }
  const month = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
  const newThisMonth = (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'region' AND substr(created_at, 1, 7) = ?").bind(month).first()).n;
  const tours = (await db.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('published', 'live') THEN 1 ELSE 0 END) AS active FROM tournaments WHERE owner_id IN (SELECT id FROM users WHERE role = 'region')").first());
  const recent = (await db.prepare(`SELECT u.id, u.name, u.login_id, IFNULL(u.plan, 'free') AS plan, u.active, u.created_at, u.last_login_at, u.cancel_at,
      (SELECT COUNT(*) FROM tournaments t WHERE t.owner_id = u.id) AS tournaments
    FROM users u WHERE u.role = 'region' ORDER BY u.created_at DESC LIMIT 30`).all()).results;
  return json({ count, newThisMonth, month, tournaments: { total: tours.n || 0, active: tours.active || 0 }, monthly: count.paid * 1000, recent });
}, 'admin');

// 団体（登録者）の削除：大会・チームマスタ・発行したアカウントなど、その団体のデータをすべて消す（元に戻せない）
// 有料プランの契約中は、確認のうえ Stripe の契約もすぐに解約する（日割りの返金はしない）
route('GET', '/api/admin/orgs/:uid', async ({ env, db, params, user }) => {
  mustSalesSuper(env, user);
  const u = await db.prepare("SELECT id, name, login_id, plan, sub_status, stripe_subscription_id FROM users WHERE id = ? AND role = 'region'").bind(params.uid).first();
  if (!u) fail(404, '団体が見つかりません');
  const n = async (sql) => (await db.prepare(sql).bind(u.id).first()).n;
  return json({ org: { id: u.id, name: u.name, login_id: u.login_id },
    tournaments: await n('SELECT COUNT(*) AS n FROM tournaments WHERE owner_id = ?'),
    masters: await n('SELECT COUNT(*) AS n FROM team_master WHERE owner_id = ?'),
    staff: await n('SELECT COUNT(*) AS n FROM users WHERE parent_id = ?'),
    subscription: !!(u.stripe_subscription_id && u.plan === 'paid' && !SUB_ENDED.includes(u.sub_status || '')) });
}, 'admin');
route('POST', '/api/admin/orgs/:uid/delete', async ({ req, env, db, params, user }) => {
  mustSalesSuper(env, user);
  const b = await body(req);
  const u = await db.prepare("SELECT * FROM users WHERE id = ? AND role = 'region'").bind(params.uid).first();
  if (!u) fail(404, '団体が見つかりません');
  if (String(b.confirm || '').trim() !== u.name) fail(400, '確認のため、団体名を正しく入力してください');
  const activeSub = !!(u.stripe_subscription_id && u.plan === 'paid' && !SUB_ENDED.includes(u.sub_status || ''));
  if (activeSub) {
    if (b.cancelSubscription !== true) fail(409, '有料プランの契約中です。契約の解約にも同意してから削除してください');
    if (!billingReady(env)) fail(503, 'Stripe の設定がないため、契約を解約できません');
    // テストのときの契約は本番の鍵では解約できない（Stripe 側にもう無い）ので、解約せずに進める
    if (sameStripeMode(env, u)) await stripeApi(env, 'DELETE', `/subscriptions/${encodeURIComponent(u.stripe_subscription_id)}`);
  }
  const tours = (await db.prepare('SELECT * FROM tournaments WHERE owner_id = ?').bind(u.id).all()).results;
  for (const t of tours) await deleteTournamentData(db, t);
  const presets = (await db.prepare('SELECT id FROM presets WHERE owner_id = ?').bind(u.id).all()).results;
  await batchAll(db, [
    ...presets.map((x) => db.prepare('DELETE FROM assets WHERE owner = ?').bind(`preset:${x.id}`)),
    db.prepare('DELETE FROM presets WHERE owner_id = ?').bind(u.id),
    db.prepare('DELETE FROM templates WHERE owner_id = ?').bind(u.id),
    db.prepare('DELETE FROM team_master WHERE owner_id = ?').bind(u.id),
    db.prepare('DELETE FROM issuers WHERE owner_id = ?').bind(u.id),
    db.prepare('DELETE FROM login_tokens WHERE email = ?').bind(u.login_id),
    db.prepare('DELETE FROM users WHERE parent_id = ?').bind(u.id),
    db.prepare('DELETE FROM users WHERE id = ?').bind(u.id),
  ]);
  return json({ ok: true, tournaments: tours.length, canceled: activeSub });
}, 'admin');

route('GET', '/api/admin/invites', async ({ env, db, user }) => {
  mustSalesSuper(env, user);
  const r = (await db.prepare(`SELECT i.id, i.note, i.created_at, i.expires_at, i.used_at, i.used_email, i.revoked, u.name AS user_name
    FROM invites i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.created_at DESC LIMIT 100`).all()).results;
  return json({ invites: r, now: Math.floor(Date.now() / 1000) });
}, 'admin');
route('POST', '/api/admin/invites', async ({ req, env, db, url, user }) => {
  mustSalesSuper(env, user);
  const b = await body(req);
  const token = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const id = uid();
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600;
  await db.prepare('INSERT INTO invites (id, token_hash, note, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(id, await sha256hex(token), clip(b.note, 100) || null, now(), expiresAt).run();
  // リンクはこの応答でだけ返す（保存するのはハッシュだけ）
  return json({ ok: true, id, expiresAt, link: `${url.origin}/admin?invite=${token}` });
}, 'admin');
route('DELETE', '/api/admin/invites/:id', async ({ env, db, params, user }) => {
  mustSalesSuper(env, user);
  await db.prepare('UPDATE invites SET revoked = 1 WHERE id = ? AND used_at IS NULL').bind(params.id).run();
  return json({ ok: true });
}, 'admin');

// 招待リンクがまだ使えるか（画面の表示を決めるため）
async function inviteRow(db, token) {
  if (!token || token.length > 100) return null;
  return db.prepare('SELECT * FROM invites WHERE token_hash = ?').bind(await sha256hex(token)).first();
}
const inviteState = (inv) => (!inv || inv.revoked ? 'invalid' : inv.used_at ? 'used' : inv.expires_at < Date.now() / 1000 ? 'expired' : 'ok');
const INVITE_MSG = { invalid: 'この招待リンクは使えません', used: 'この招待リンクはすでに使われています', expired: 'この招待リンクの有効期限（24時間）が切れています' };
route('POST', '/api/auth/invite/check', async ({ req, env, db }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (!(await rateLimit(db, `invite:${ip}`, 30, 900)).ok) fail(429, 'しばらくしてからお試しください');
  const b = await body(req);
  const st = inviteState(await inviteRow(db, String(b.token || '')));
  if (st !== 'ok') fail(400, INVITE_MSG[st]);
  return json({ ok: true });
});
// 招待を使う：ログイン中の団体ならその団体に、そうでなければ新しく登録してそのままログイン（有料プランと同じ内容を無料で）
route('POST', '/api/auth/invite/accept', async ({ req, env, db, url }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (!(await rateLimit(db, `invite:${ip}`, 30, 900)).ok) fail(429, 'しばらくしてからお試しください');
  const b = await body(req);
  const token = String(b.token || '');
  const inv = await inviteRow(db, token);
  const st = inviteState(inv);
  if (st !== 'ok') fail(400, INVITE_MSG[st]);
  const me = await currentUser(req, env, db);
  let target = null;
  let email = '';
  if (me) {
    if (me.role !== 'region') fail(403, '招待リンクは、団体のアカウントで使えます。いったんログアウトしてから開いてください');
    target = await db.prepare('SELECT * FROM users WHERE id = ?').bind(me.id).first();
    email = target.login_id;
  } else {
    email = clip(b.email, 120).toLowerCase();
    const orgName = clip(b.name, 60);
    if (!EMAIL_RE.test(email)) fail(400, 'メールアドレスを正しく入力してください');
    if (!orgName) fail(400, '団体名を入力してください');
    if (b.agree !== true) fail(400, '利用規約とプライバシーポリシーへの同意が必要です');
    // 登録済みのアドレスは、本人のログインを確かめてから使ってもらう（他人のアカウントを書き換えられないように）
    if (await db.prepare('SELECT id FROM users WHERE login_id = ?').bind(email).first()) {
      fail(409, 'このメールアドレスはすでに登録されています。先にログインしてから、もう一度この招待リンクを開いてください');
    }
  }
  if (target && target.plan === 'paid' && !SUB_ENDED.includes(target.sub_status || '')) fail(409, 'すでに有料プランをご利用中です。招待リンクは別の方にお使いください');
  // 1回限り：使える招待だけを使用済みにする（同時に2人が押しても1人だけ）
  const nowSec = Math.floor(Date.now() / 1000);
  const r = await db.prepare('UPDATE invites SET used_at = ?, used_email = ? WHERE id = ? AND used_at IS NULL AND revoked = 0 AND expires_at > ?').bind(now(), email, inv.id, nowSec).run();
  if (!r.meta || !r.meta.changes) fail(400, INVITE_MSG.used);
  let headers = {};
  if (target) {
    await db.prepare("UPDATE users SET plan = 'invited', updated_at = ? WHERE id = ?").bind(now(), target.id).run();
  } else {
    const hp = await hashPassword(b64url(crypto.getRandomValues(new Uint8Array(24))));
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO users (id, login_id, name, region, role, pass_hash, pass_salt, iterations, active, session_ver, plan, created_at, updated_at, last_login_at) VALUES (?, ?, ?, NULL, 'region', ?, ?, ?, 1, 1, 'invited', ?, ?, ?)")
      .bind(id, email, clip(b.name, 60), hp.hash, hp.salt, hp.iterations, now(), now(), now()).run();
    target = { id, session_ver: 1, name: clip(b.name, 60) };
    headers = { 'Set-Cookie': await issueAdmin(env, id, 1, EMAIL_SESSION_TTL) };
  }
  await db.prepare('UPDATE invites SET user_id = ? WHERE id = ?').bind(target.id, inv.id).run();
  try {
    await sendMail(env, email, '【INFINEX 大会運営】ご招待ありがとうございます', [
      `${target.name || ''} 様`, '招待プラン（有料プランと同じ内容）でご利用いただけるようになりました。',
      '次からは、ログイン画面でこのメールアドレスを入れると、ログイン用のリンクが届きます（パスワードは不要です）。',
    ], `${url.origin}/admin`, '管理画面を開く');
  } catch { /* メールが送れなくても、登録は済んでいる */ }
  return json({ ok: true }, 200, headers);
});

// ---------- 販売用：メールのリンクでログイン・新規登録 ----------
// 販売用（EDITION=sales）だけで使う。パスワードは持たず、メールに届くリンクを押すとログインできる
// 受付開始は SIGNUP_OPEN=1。それまでは新規登録を受け付けない（登録済みのアカウントのログインはできる）
const isSales = (env) => env.EDITION === 'sales';
const signupOpen = (env) => env.SIGNUP_OPEN === '1' || env.SIGNUP_OPEN === 'true';
const mailReady = (env) => !!(env.RESEND_API_KEY && env.MAIL_FROM);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK_TTL = 30 * 60; // ログイン用リンクの有効期限（30分）
const EMAIL_SESSION_TTL = 30 * 24 * 60 * 60; // メールでログインした団体のログイン保持（30日。使うたびに延ばす）
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function sendMail(env, to, subject, lines, link, linkLabel) {
  if (env.MAIL_DEBUG === '1') { console.log('MAIL', to, subject, link || ''); return; } // 確認用（ローカル）
  const text = [...lines, ...(link ? ['', `${linkLabel}：`, link] : []), '', '―――', 'INFINEX 大会運営', 'このメールに心当たりがない場合は、何もせずに削除してください。'].join('\n');
  const html = `<div style="font-family:sans-serif;line-height:1.7;color:#111;max-width:520px">${lines.map((l) => `<p style="margin:0 0 10px">${escHtml(l)}</p>`).join('')}`
    + (link ? `<p style="margin:20px 0"><a href="${escHtml(link)}" style="display:inline-block;background:#0B0D0C;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">${escHtml(linkLabel)}</a></p><p style="font-size:12px;color:#666;word-break:break-all">ボタンが押せないときは、次のURLを開いてください。<br>${escHtml(link)}</p>` : '')
    + '<p style="font-size:12px;color:#666;margin-top:24px">INFINEX 大会運営<br>このメールに心当たりがない場合は、何もせずに削除してください。</p></div>';
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text, html }),
  });
  if (!r.ok) {
    console.error('mail', r.status, await r.text().catch(() => ''));
    fail(502, 'メールを送れませんでした。時間をおいてもう一度お試しください');
  }
}
const salesOrgUser = (db, email) => db.prepare("SELECT * FROM users WHERE login_id = ? AND role = 'region'").bind(email).first();

route('GET', '/api/auth/config', async ({ env }) => json({ sales: isSales(env), signupOpen: isSales(env) && signupOpen(env), mailReady: mailReady(env) }));

// ログイン・新規登録のリンクをメールで送る。登録の有無が外から分からないよう、結果はいつも同じ
route('POST', '/api/auth/request', async ({ req, env, db, url }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  if (!mailReady(env) && env.MAIL_DEBUG !== '1') fail(503, 'メール送信の設定が完了していません。しばらくしてからお試しください');
  const b = await body(req);
  const email = clip(b.email, 120).toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, 'メールアドレスを正しく入力してください');
  const signup = b.mode === 'signup';
  const orgName = clip(b.name, 60);
  if (signup && !signupOpen(env)) fail(403, '新規登録の受付はまだ始まっていません');
  if (signup && !orgName) fail(400, '団体名を入力してください');
  if (signup && b.agree !== true) fail(400, '利用規約とプライバシーポリシーへの同意が必要です');
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  for (const [key, max] of [[`mail:${ip}`, 10], [`mailto:${email}`, 3]]) {
    const rl = await rateLimit(db, key, max);
    if (!rl.ok) fail(429, `送信の回数が上限に達しました。${Math.ceil(rl.retryAfter / 60)}分後にもう一度お試しください`);
  }
  const u = await salesOrgUser(db, email);
  const base = `${url.origin}/admin`;
  if (!u && !signup) {
    // 未登録のアドレスでログインしようとしたとき：登録の案内だけを送る
    await sendMail(env, email, '【INFINEX 大会運営】ログインのご案内', [
      'ログインのお手続きがありましたが、このメールアドレスはまだ登録されていません。',
      signupOpen(env) ? '新規登録は、ログイン画面の「新規登録」から行えます。' : '新規登録の受付開始まで、もうしばらくお待ちください。',
    ], signupOpen(env) ? `${base}?signup=1` : '', '新規登録の画面を開く');
    return json({ ok: true });
  }
  if (u && !u.active) {
    await sendMail(env, email, '【INFINEX 大会運営】ログインのご案内', ['このアカウントは現在停止されています。お問い合わせください。'], '', '');
    return json({ ok: true });
  }
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = b64url(raw);
  const kind = u ? 'login' : 'signup';
  if (Math.random() < 0.05) await db.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(Math.floor(Date.now() / 1000) - 86400).run();
  await db.prepare('INSERT INTO login_tokens (hash, email, kind, name, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256hex(token), email, kind, kind === 'signup' ? orgName : null, Math.floor(Date.now() / 1000) + LINK_TTL, now()).run();
  const link = `${base}?login=${token}`;
  if (kind === 'signup') {
    await sendMail(env, email, '【INFINEX 大会運営】新規登録の確認', [
      `${orgName} 様`, 'INFINEX 大会運営へのお申し込みありがとうございます。',
      '下のボタンを押すと登録が完了し、そのままログインします（30分以内に1回だけ使えます）。',
    ], link, '登録を完了してログイン');
  } else {
    await sendMail(env, email, '【INFINEX 大会運営】ログイン用のリンク', [
      `${u.name} 様`, '下のボタンを押すとログインします（30分以内に1回だけ使えます）。',
    ], link, 'ログインする');
  }
  return json(env.MAIL_DEBUG === '1' ? { ok: true, debugLink: link } : { ok: true });
});

// メールのリンクを開いた画面から送られる。リンクの先読み（メールソフトの安全確認）で使われてしまわないよう、画面のボタン（POST）で受け付ける
route('POST', '/api/auth/verify', async ({ req, env, db }) => {
  if (!isSales(env)) fail(404, 'APIが見つかりません');
  const b = await body(req);
  const token = clip(b.token, 100);
  const ng = () => fail(400, 'リンクの有効期限が切れているか、すでに使われています。もう一度メールを送ってください');
  if (!token) ng();
  const hash = await sha256hex(token);
  const nowSec = Math.floor(Date.now() / 1000);
  // 使用済みにできたときだけ進む（同時に2回押されても1回だけ）
  const r = await db.prepare('UPDATE login_tokens SET used_at = ? WHERE hash = ? AND used_at IS NULL AND expires_at >= ?').bind(nowSec, hash, nowSec).run();
  if (!r.meta || !r.meta.changes) ng();
  const t = await db.prepare('SELECT * FROM login_tokens WHERE hash = ?').bind(hash).first();
  let u = await salesOrgUser(db, t.email);
  let created = false;
  if (!u) {
    if (t.kind !== 'signup') ng();
    if (!signupOpen(env)) fail(403, '新規登録の受付はまだ始まっていません');
    const other = await db.prepare('SELECT id FROM users WHERE login_id = ?').bind(t.email).first();
    if (other) fail(409, 'このメールアドレスは別のアカウントで使われています。お問い合わせください');
    // パスワードは使わない（ログインはメールのリンクだけ）。列を埋めるため、だれにも分からない値を入れておく
    const hp = await hashPassword(b64url(crypto.getRandomValues(new Uint8Array(24))));
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO users (id, login_id, name, region, role, pass_hash, pass_salt, iterations, active, session_ver, created_at, updated_at) VALUES (?, ?, ?, NULL, 'region', ?, ?, ?, 1, 1, ?, ?)")
      .bind(id, t.email, t.name || t.email, hp.hash, hp.salt, hp.iterations, now(), now()).run();
    u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    created = true;
  }
  if (!u.active) fail(403, 'このアカウントは現在停止されています');
  await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), u.id).run();
  return json({ ok: true, created }, 200, { 'Set-Cookie': await issueAdmin(env, u.id, u.session_ver, EMAIL_SESSION_TTL) });
});

route('POST', '/api/admin/logout', async ({ req, env, db }) => {
  const sc = await leaveDemo(req, env, db);
  if (sc) return withCookies(json({ ok: true, demo: true }), sc); // デモを終える（紹介ページへ戻る）
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('adm', '', 0) });
});

route('GET', '/api/admin/me', async ({ req, env, db }) => {
  const user = await currentUser(req, env, db);
  // 販売用のメールでログインする団体：画面を開くたびにログインの期限を30日後まで延ばす（1日に1回まで）
  if (user && isSales(env) && user.role === 'region' && String(user.login_id || '').includes('@')) {
    const a = await readAdmin(req, env);
    if (a && a.exp - Date.now() / 1000 < EMAIL_SESSION_TTL - 86400) {
      return json({ admin: true, user, sales: true, plan: await planSummary(env, db, user) }, 200, { 'Set-Cookie': await issueAdmin(env, a.uid, a.ver, EMAIL_SESSION_TTL) });
    }
  }
  return json({ admin: !!user, user, sales: isSales(env), plan: user ? await planSummary(env, db, user) : null });
});

// 自分のパスワードを変更（地域管理者）
route('POST', '/api/admin/password', async ({ req, env, db, user }) => {
  if (user.id === 'root') fail(400, '全体管理者のパスワードは Cloudflare の設定（ADMIN_PASSWORD）で変更してください');
  const b = await body(req);
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!(await verifyPassword(String(b.current || ''), u))) fail(400, '今のパスワードが違います');
  const next = checkPassword(b.next);
  const h = await hashPassword(next);
  await db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ?, iterations = ?, session_ver = session_ver + 1, updated_at = ? WHERE id = ?')
    .bind(h.hash, h.salt, h.iterations, now(), u.id).run();
  // 変更後もこの端末ではログインしたままにする（ほかの端末は無効になる）
  return json({ ok: true }, 200, { 'Set-Cookie': await issueAdmin(env, u.id, u.session_ver + 1) });
}, 'score');

// ---------- スコア管理者の発行・編集 ----------

route('GET', '/api/admin/scorers', async ({ db, user }) => {
  const r = isSuper(user)
    ? await db.prepare(`SELECT s.id, s.login_id, s.name, s.role, s.active, s.scope, s.parent_id, s.last_login_at, s.created_at, p.name AS parent_name, p.region AS parent_region
        FROM users s LEFT JOIN users p ON p.id = s.parent_id WHERE s.role IN ('scorer', 'operator') ORDER BY p.region, s.name`).all()
    : await db.prepare("SELECT id, login_id, name, role, active, scope, parent_id, last_login_at, created_at FROM users WHERE role IN ('scorer', 'operator') AND parent_id = ? ORDER BY name").bind(user.id).all();
  // 担当の大会の名前（自分の一覧に無い大会＝ほかの管理者が割り当てた大会も、名前で表示できるように）
  const ids = [...new Set(r.results.flatMap((x) => { try { return JSON.parse(x.scope || '[]'); } catch { return []; } }))];
  const names = {};
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    for (const t of (await db.prepare(`SELECT id, name FROM tournaments WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results) names[t.id] = t.name;
  }
  return json({ scorers: r.results.map((x) => {
    const scope = JSON.parse(x.scope || '[]');
    return { ...x, scope, scope_names: Object.fromEntries(scope.filter((id) => names[id]).map((id) => [id, names[id]])), parent_name: x.parent_id === 'root' ? '全体管理者' : x.parent_name || '' };
  }) });
}, 'admin');

route('POST', '/api/admin/scorers', async ({ req, env, db, user }) => {
  const b = await body(req);
  const loginId = checkLoginId(b.login_id);
  if (loginId === (env.ADMIN_ID || 'admin').toLowerCase()) fail(400, 'このログインIDは使えません');
  if (await db.prepare('SELECT id FROM users WHERE login_id = ?').bind(loginId).first()) fail(409, 'このログインIDはすでに使われています');
  const name = clip(b.name, 60);
  if (!name) fail(400, '名前を入力してください');
  // 販売用：1つの団体で発行できる数（大会運営者5人・スコア管理者10人）
  const role = b.role === 'operator' ? 'operator' : 'scorer';
  if (planKey(env, user)) {
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE parent_id = ? AND role = ?').bind(user.id, role).first()).n;
    if (n >= STAFF_LIMIT[role]) fail(402, `${role === 'operator' ? '大会運営者' : 'スコア管理者'}は、1つの団体で${STAFF_LIMIT[role]}人まで発行できます。使わなくなったアカウントを削除してから発行してください`, { code: 'plan_limit', what: role });
  }
  const scope = await checkScope(db, user, b.tournament_ids);
  const h = await hashPassword(checkPassword(b.password));
  const id = uid();
  await db.prepare(`INSERT INTO users (id, login_id, name, region, role, pass_hash, pass_salt, iterations, active, session_ver, parent_id, scope, created_at, updated_at)
    VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`)
    .bind(id, loginId, name, b.role === 'operator' ? 'operator' : 'scorer', h.hash, h.salt, h.iterations, user.id === 'root' ? 'root' : user.id, JSON.stringify(scope), now(), now()).run();
  return json({ ok: true, id });
}, 'admin');

route('PATCH', '/api/admin/scorers/:sid', async ({ req, db, params, user }) => {
  const sc = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.sid).first();
  if (!canManageScorer(user, sc)) fail(404, 'スコア管理者が見つかりません');
  const b = await body(req);
  let hash = sc.pass_hash, salt = sc.pass_salt, iter = sc.iterations, ver = sc.session_ver;
  if (b.password) { const h = await hashPassword(checkPassword(b.password)); hash = h.hash; salt = h.salt; iter = h.iterations; ver += 1; }
  const active = b.active !== undefined ? (b.active ? 1 : 0) : sc.active;
  if (active !== sc.active) ver += 1;
  let prev = [];
  try { prev = JSON.parse(sc.scope || '[]') || []; } catch { prev = []; }
  const scope = b.tournament_ids !== undefined ? JSON.stringify(await checkScope(db, user, b.tournament_ids, prev)) : sc.scope;
  await db.prepare('UPDATE users SET name = ?, active = ?, pass_hash = ?, pass_salt = ?, iterations = ?, session_ver = ?, scope = ?, updated_at = ? WHERE id = ?')
    .bind(b.name !== undefined ? clip(b.name, 60) || sc.name : sc.name, active, hash, salt, iter, ver, scope, now(), sc.id).run();
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/scorers/:sid', async ({ db, params, user }) => {
  const sc = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.sid).first();
  if (!canManageScorer(user, sc)) fail(404, 'スコア管理者が見つかりません');
  await db.prepare('DELETE FROM users WHERE id = ?').bind(sc.id).run();
  return json({ ok: true });
}, 'admin');

// スコア管理者の画面用：担当する大会の一覧（承認待ちの件数つき）
route('GET', '/api/score/tournaments', async ({ db, user }) => {
  // 準備中の大会も「準備中」として一覧に出す（開けるのは公開中・開催中・終了の大会だけ）
  const all = (await db.prepare('SELECT id, slug, name, date, end_date, venue, status, owner_id, logo FROM tournaments ORDER BY date DESC').all()).results;
  // 大会運営者・スコア管理者は公開されてから開ける。管理者（運営者モード）は準備中の大会も開ける
  const adminRole = user.role === 'super' || user.role === 'region';
  // ロゴの画像の配信（/img/t/）は公開中・ロゴ表示ありの大会だけなので、担当の一覧には画像のデータをそのまま渡す（準備中・ロゴ非表示の大会でも出る）
  const list = all.filter((t) => canAccess(user, t)).map((t) => ({ ...t, logo: t.logo || null, ready: adminRole || t.status !== 'draft' }));
  const pend = list.length ? (await db.prepare(`SELECT c.tournament_id AS tid, COUNT(*) AS n FROM matches m JOIN categories c ON c.id = m.category_id
    WHERE m.status = 'provisional' GROUP BY c.tournament_id`).all()).results : [];
  const by = Object.fromEntries(pend.map((x) => [x.tid, x.n]));
  // カテゴリ名（U9・U10など）も一覧に出して、同じ名前の大会を取り違えないようにする（読むだけ）
  const cats = {};
  if (list.length) for (const c of (await db.prepare('SELECT tournament_id, name FROM categories ORDER BY sort, created_at').all()).results) (cats[c.tournament_id] ||= []).push({ name: c.name });
  return json({ tournaments: list.map(({ owner_id, ...t }) => ({ ...t, pending: by[t.id] || 0, categories: cats[t.id] || [] })) });
}, 'score');

// スコア管理者の画面用：大会の試合データ（関係者と同じく仮登録の結果も含む）
route('GET', '/api/score/tournaments/:id', async ({ db, params, user, url }) => {
  const t = await getTournament(db, params.id, user);
  if (url.searchParams.get('rev') === String(t.rev)) return json({ unchanged: true, rev: t.rev });
  const payload = await publicPayload(db, t, 'relative');
  // 承認待ちの試合：LINEから報告した人のアイコン（運営の画面だけに出す。保護者の画面には出さない）
  const pics = (await db.prepare("SELECT m.id, m.reported_pic FROM matches m JOIN categories c ON c.id = m.category_id WHERE c.tournament_id = ? AND m.status = 'provisional' AND m.reported_pic IS NOT NULL").bind(t.id).all()).results;
  if (pics.length) {
    const byId = Object.fromEntries(pics.map((r) => [r.id, r.reported_pic]));
    for (const c of payload.categories) for (const m of c.matches) if (byId[m.id]) m.reported_pic = byId[m.id];
  }
  // 審判用リンク：本部の許可を待っている人の数（運営タブに出す）
  const trc = teamReportCfg(t);
  // お知らせ：本部の画面では、非表示にしたものも出す（管理のため）
  if (user.role !== 'scorer') payload.tournament.notices = await listNotices(db, t.id, true);
  if (trc && trc.token && trApproval(trc)) payload.trPending = (await db.prepare("SELECT COUNT(*) AS n FROM team_reporters WHERE tournament_id = ? AND status = 'pending'").bind(t.id).first()).n;
  return json(payload);
}, 'score');

// ---------- 全体管理者: 地域管理者のアカウントと利用状況 ----------

function checkPassword(v) {
  const p = String(v || '');
  if (p.length < 10) fail(400, 'パスワードは10文字以上にしてください');
  if (p.length > 200) fail(400, 'パスワードが長すぎます');
  return p;
}
function checkLoginId(v) {
  const id = String(v || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(id)) fail(400, 'ログインIDは半角の英小文字・数字・記号（. _ -）で3〜40文字にしてください');
  return id;
}

route('GET', '/api/admin/users', async ({ env, db, user }) => {
  mustSuper(user);
  const year = String(new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear());
  const stats = `
    (SELECT COUNT(*) FROM tournaments t WHERE t.owner_id = @OWNER@) AS total,
    (SELECT COUNT(*) FROM tournaments t WHERE t.owner_id = @OWNER@ AND substr(t.date, 1, 4) = ?) AS this_year,
    (SELECT COUNT(*) FROM tournaments t WHERE t.owner_id = @OWNER@ AND t.status = 'finished') AS finished,
    (SELECT COUNT(*) FROM tournaments t WHERE t.owner_id = @OWNER@ AND t.status IN ('published', 'live')) AS active_now,
    (SELECT MAX(t.date) FROM tournaments t WHERE t.owner_id = @OWNER@) AS last_date,
    (SELECT COUNT(*) FROM teams tm JOIN categories c ON c.id = tm.category_id JOIN tournaments t ON t.id = c.tournament_id WHERE t.owner_id = @OWNER@) AS teams`;
  const r = await db.prepare(`SELECT u.id, u.login_id, u.name, u.region, u.role, u.active, u.plan, u.created_at, u.last_login_at, ${stats.replaceAll('@OWNER@', 'u.id')} FROM users u WHERE u.role NOT IN ('scorer', 'operator') ORDER BY u.region, u.name`)
    .bind(year).all();
  // 全体管理者（既存の大会を含む）
  const rootStats = await db.prepare(`SELECT ${stats.replaceAll('t.owner_id = @OWNER@', "(t.owner_id IS NULL OR t.owner_id = 'root')")}`).bind(year).first();
  return json({ year, users: r.results, root: { ...ROOT, ...rootStats }, sales: isSales(env) });
}, 'admin');

route('POST', '/api/admin/users', async ({ req, env, db, user }) => {
  mustSuper(user);
  const b = await body(req);
  const loginId = checkLoginId(b.login_id);
  if (loginId === (env.ADMIN_ID || 'admin').toLowerCase()) fail(400, 'このログインIDは使えません');
  if (await db.prepare('SELECT id FROM users WHERE login_id = ?').bind(loginId).first()) fail(409, 'このログインIDはすでに使われています');
  const name = clip(b.name, 60);
  if (!name) fail(400, '名前を入力してください');
  const h = await hashPassword(checkPassword(b.password));
  // region：地域管理者／viewer：閲覧専用（設定の確認だけ）／super：全体管理者
  const role = b.role === 'super' ? 'super' : b.role === 'viewer' ? 'viewer' : 'region';
  const id = uid();
  await db.prepare('INSERT INTO users (id, login_id, name, region, role, pass_hash, pass_salt, iterations, active, session_ver, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)')
    .bind(id, loginId, name, clip(b.region, 40) || null, role, h.hash, h.salt, h.iterations, now(), now()).run();
  return json({ ok: true, id });
}, 'admin');

route('PATCH', '/api/admin/users/:uid', async ({ req, db, params, user }) => {
  mustSuper(user);
  const u = await db.prepare('SELECT * FROM users WHERE id = ?').bind(params.uid).first();
  if (!u) fail(404, '管理者が見つかりません');
  const b = await body(req);
  let hash = u.pass_hash, salt = u.pass_salt, iter = u.iterations, ver = u.session_ver;
  if (b.password) {
    const h = await hashPassword(checkPassword(b.password));
    hash = h.hash; salt = h.salt; iter = h.iterations; ver += 1; // 再設定したら、その管理者の古いログインは無効
  }
  // 販売用：料金プラン（全体管理者が手動で変える。支払いの仕組みからも変わる）
  if (b.plan !== undefined && u.role === 'region') {
    await db.prepare('UPDATE users SET plan = ? WHERE id = ?').bind(['paid', 'invited', 'ended'].includes(b.plan) ? b.plan : null, u.id).run();
  }
  const active = b.active !== undefined ? (b.active ? 1 : 0) : u.active;
  if (active !== u.active) ver += 1; // 停止したら、すぐにログアウトさせる
  await db.prepare('UPDATE users SET name = ?, region = ?, role = ?, active = ?, pass_hash = ?, pass_salt = ?, iterations = ?, session_ver = ?, updated_at = ? WHERE id = ?').bind(
    b.name !== undefined ? clip(b.name, 60) || u.name : u.name,
    b.region !== undefined ? clip(b.region, 40) || null : u.region,
    ['super', 'region', 'viewer'].includes(b.role) && !isStaffRole(u.role) ? b.role : u.role,
    active, hash, salt, iter, ver, now(), u.id).run();
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/users/:uid', async ({ db, params, user }) => {
  mustSuper(user);
  const n = await db.prepare('SELECT COUNT(*) AS n FROM tournaments WHERE owner_id = ?').bind(params.uid).first();
  if (n.n) fail(409, `この管理者の大会が${n.n}件あるため削除できません。利用を止める場合は「停止」にしてください`);
  await db.batch([
    db.prepare('DELETE FROM users WHERE parent_id = ?').bind(params.uid),
    db.prepare('DELETE FROM users WHERE id = ?').bind(params.uid),
  ]);
  return json({ ok: true });
}, 'admin');

// ---------- 管理者: 大会 ----------

route('GET', '/api/admin/tournaments', async ({ db, user }) => {
  const [r, c] = await Promise.all([
    isSuper(user)
      ? db.prepare(`SELECT t.id, t.slug, t.name, t.date, t.end_date, t.venue, t.status, t.logo, t.show_logo, t.owner_id, t.shared_with, json_extract(t.settings, '$.mode') AS mode, u.name AS owner_name, u.region AS owner_region
          FROM tournaments t LEFT JOIN users u ON u.id = t.owner_id ORDER BY t.date DESC, t.created_at DESC`).all()
      : (async () => {
        const own = (await db.prepare("SELECT id, slug, name, date, end_date, venue, status, logo, show_logo, owner_id, json_extract(settings, '$.mode') AS mode FROM tournaments WHERE owner_id = ? ORDER BY date DESC, created_at DESC").bind(user.id).all()).results;
        const sh = (await db.prepare("SELECT id, slug, name, date, end_date, venue, status, logo, show_logo, owner_id, shared_with, json_extract(settings, '$.mode') AS mode FROM tournaments WHERE shared_with IS NOT NULL AND (owner_id IS NULL OR owner_id != ?) ORDER BY date DESC, created_at DESC").bind(user.id).all()).results
          .filter((t) => isSharedTo(user, t)).map(({ shared_with, ...t }) => ({ ...t, shared: true }));
        return { results: [...own, ...sh] };
      })(),
    db.prepare(`SELECT c.id, c.tournament_id, c.name, c.config,
        (SELECT COUNT(*) FROM teams t WHERE t.category_id = c.id) AS team_count,
        (SELECT COUNT(*) FROM matches m WHERE m.category_id = c.id) AS match_count,
        (SELECT COUNT(*) FROM matches m WHERE m.category_id = c.id AND m.status = 'confirmed') AS done_count,
        (SELECT COUNT(*) FROM matches m WHERE m.category_id = c.id AND m.status = 'provisional') AS pending_count
      FROM categories c ORDER BY c.sort, c.created_at`).all(),
  ]);
  const cats = {};
  for (const x of c.results) {
    const cfg = normalizeConfig(JSON.parse(x.config));
    (cats[x.tournament_id] ||= []).push({ id: x.id, name: x.name, format: cfg.format, groups: cfg.groups, courts: cfg.courts,
      team_count: x.team_count, match_count: x.match_count, done_count: x.done_count, pending_count: x.pending_count });
  }
  return json({ tournaments: r.results.map((t) => ({ ...t, shared_with: t.shared_with !== undefined ? sharedWith(t) : undefined, logo: t.show_logo ? t.logo : null, categories: cats[t.id] || [] })) });
}, 'admin');

route('POST', '/api/admin/tournaments', async ({ req, env, db, user }) => {
  const b = await body(req);
  if (!b.name || !String(b.name).trim()) fail(400, '大会名を入力してください');
  await mustTournamentRoom(env, db, user);
  b.name = clip(b.name, 80); b.venue = b.venue ? clip(b.venue, 80) : b.venue;
  const id = uid();
  const end = checkRange(b.date || null, b.end_date || null);
  const simple = b.mode === 'simple';
  await db.prepare('INSERT INTO tournaments (id, slug, name, date, end_date, venue, pin, owner_id, created_at, updated_at, settings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, randomSlug(), String(b.name).trim(), b.date || null, end, b.venue || null, randomPin(), user.id === 'root' ? null : user.id, now(), now(), simple ? JSON.stringify({ mode: 'simple' }) : '{}').run();
  // かんたん作成：カテゴリも1つ一緒に作る（試合の形式などは、あとで設定タブで変えられる）
  let categoryId = null;
  if (simple && b.category) {
    const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(id).first();
    const cfg = normalizeConfig({ ...(b.config && typeof b.config === 'object' ? b.config : {}), dayDates: tournamentDates(t) });
    categoryId = uid();
    await db.prepare('INSERT INTO categories (id, tournament_id, name, sort, config, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(categoryId, id, clip(b.category, 30) || 'U12', 0, JSON.stringify(cfg), now()).run();
  }
  return json({ id, category_id: categoryId });
}, 'admin');

route('GET', '/api/admin/tournaments/:id', async ({ db, params, url, user }) => {
  const t = await getTournamentForRead(db, params.id, user);
  if (url.searchParams.get('rev') === String(t.rev)) return json({ unchanged: true, rev: t.rev });
  const cats = await loadFull(db, t);
  const out = cats.map((c) => {
    const len = matchLength(c.config);
    const names = Object.fromEntries(c.teams.map((x) => [x.id, x.name]));
    return { ...c, warnings: scheduleWarnings(c.config, c.matches, (id) => names[id] || '未定'), matchLength: len, tm_teams: tmOf(readSettings(t), c.id), tm_opp: tmOppOf(readSettings(t), c.matches), ...withdrawnRanks(c, withdrawnOf(readSettings(t), c.id)) };
  });
  const sponsors = await listSponsors(db, t.id, true);
  const settings = readSettings(t);
  return json({ tournament: { ...publicTournament(t, true), sponsors: publicSponsors(sponsors), settings, parking: publicParking(settings), owner_id: t.owner_id || null,
    readonly: !!t.readonly, shared_with: isSuper(user) ? sharedWith(t) : undefined, pin: t.readonly ? null : t.pin },
    categories: out, sponsors, lost: await listLost(db, t.id, true), notices: await listNotices(db, t.id, true),
    swaps: (await db.prepare('SELECT id, team_id, created_at, before, after FROM team_swaps WHERE tournament_id = ? AND undone_at IS NULL ORDER BY created_at').bind(t.id).all()).results
      .map((x) => ({ id: x.id, team_id: x.team_id, created_at: x.created_at, before: { name: JSON.parse(x.before).name }, after: { name: JSON.parse(x.after).name } })) });
}, 'admin');

// ---------- 当日のチームの入れ替え ----------
// 来られなくなったチームの枠に、別のチームを入れる。枠（チームの番号）はそのままなので、日程・組み合わせ・結果はそのまま
// 新しいチームが入る。前の名前・ロゴなどは team_swaps に残し、［元に戻す］で戻せる
route('GET', '/api/admin/tournaments/:id/swap-masters', async ({ env, db, params, user }) => {
  await getTournament(db, params.id, user);
  const sc = ownerIn(masterOwners(env, user));
  const rows = (await db.prepare(`SELECT id, name, short_name, prefecture, length(logo) AS logo_len FROM team_master WHERE 1 = 1${sc.sql} ORDER BY prefecture, name`).bind(...sc.binds).all()).results;
  return json({ masters: rows.map(({ logo_len, ...m }) => ({ ...m, has_logo: !!logo_len })) });
}, 'admin');

route('POST', '/api/admin/teams/:id/swap', async ({ env, db, params, req, user }) => {
  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').bind(params.id).first();
  if (!team) fail(404, 'チームが見つかりません');
  const c = await getCategory(db, team.category_id, user);
  const b = await body(req);
  let after;
  if (b.master_id) {
    const m = await db.prepare('SELECT * FROM team_master WHERE id = ?').bind(b.master_id).first();
    if (!m || !masterVisible(masterOwners(env, user), m)) fail(404, 'チームマスタが見つかりません');
    after = { name: clip(b.name, 60) || m.name, short_name: m.short_name || null, club: m.name, logo: m.logo || null, prefecture: m.prefecture || null, master_id: m.id };
  } else {
    const name = clip(b.name, 60);
    if (!name) fail(400, '入れ替えるチームの名前を入れてください');
    after = { name, short_name: null, club: name, logo: null, prefecture: clip(b.prefecture, 12) || null, master_id: null };
  }
  const dup = await db.prepare('SELECT id FROM teams WHERE category_id = ? AND id != ? AND name = ?').bind(team.category_id, team.id, after.name).first();
  if (dup) fail(409, 'そのチームは、このカテゴリにすでに入っています');
  const before = { name: team.name, short_name: team.short_name, club: team.club, logo: team.logo, prefecture: team.prefecture ?? null, master_id: team.master_id ?? null };
  const sid = crypto.randomUUID();
  await db.batch([
    db.prepare('UPDATE teams SET name = ?, short_name = ?, club = ?, logo = ?, prefecture = ?, master_id = ? WHERE id = ?')
      .bind(after.name, after.short_name, after.club, after.logo, after.prefecture, after.master_id, team.id),
    db.prepare('INSERT INTO team_swaps (id, team_id, tournament_id, created_at, before, after, by_user) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(sid, team.id, c.tournament_id, now(), JSON.stringify(before), JSON.stringify({ name: after.name, master_id: after.master_id }), user.id),
  ]);
  await bump(db, c.tournament_id);
  return json({ ok: true, id: sid, from: before.name, to: after.name });
}, 'admin');

route('POST', '/api/admin/team-swaps/:id/undo', async ({ db, params, user }) => {
  const sw = await db.prepare('SELECT * FROM team_swaps WHERE id = ?').bind(params.id).first();
  if (!sw || sw.undone_at) fail(404, '元に戻せる入れ替えがありません');
  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').bind(sw.team_id).first();
  if (!team) fail(404, 'チームが見つかりません');
  const c = await getCategory(db, team.category_id, user);
  const later = await db.prepare('SELECT id FROM team_swaps WHERE team_id = ? AND undone_at IS NULL AND created_at > ?').bind(team.id, sw.created_at).first();
  if (later) fail(409, 'このあとにも入れ替えがあります。新しい入れ替えから順に戻してください');
  const bf = JSON.parse(sw.before);
  await db.batch([
    db.prepare('UPDATE teams SET name = ?, short_name = ?, club = ?, logo = ?, prefecture = ?, master_id = ? WHERE id = ?')
      .bind(bf.name, bf.short_name ?? null, bf.club ?? null, bf.logo ?? null, bf.prefecture ?? null, bf.master_id ?? null, team.id),
    db.prepare('UPDATE team_swaps SET undone_at = ? WHERE id = ?').bind(now(), sw.id),
  ]);
  await bump(db, c.tournament_id);
  return json({ ok: true, name: bf.name });
}, 'admin');

const STATUSES = ['draft', 'published', 'live', 'finished'];

route('PATCH', '/api/admin/tournaments/:id', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  if (b.shared_with !== undefined) {
    mustSuper(user);
    let v = b.shared_with;
    if (v === 'all') v = 'all';
    else if (Array.isArray(v)) {
      const ids = [...new Set(v.map(String))];
      for (const uid2 of ids) {
        const u = await db.prepare("SELECT id FROM users WHERE id = ? AND role = 'region'").bind(uid2).first();
        if (!u) fail(400, '共有先の地域管理者が見つかりません');
      }
      v = ids.length ? ids : null;
    } else v = null;
    await db.prepare('UPDATE tournaments SET shared_with = ? WHERE id = ?').bind(v ? JSON.stringify(v) : null, t.id).run();
    if (Object.keys(b).length === 1) return json({ ok: true });
  }
  const next = {
    name: b.name !== undefined ? clip(b.name, 80) || t.name : t.name,
    date: b.date !== undefined ? b.date || null : t.date,
    venue: b.venue !== undefined ? clip(b.venue, 80) || null : t.venue,
    logo: b.logo !== undefined ? checkLogo(b.logo) : t.logo,
    show_logo: b.show_logo !== undefined ? (b.show_logo ? 1 : 0) : t.show_logo,
    status: b.status !== undefined ? b.status : t.status,
  };
  if (!STATUSES.includes(next.status)) fail(400, '大会の状態が正しくありません');
  next.end_date = checkRange(next.date, b.end_date !== undefined ? b.end_date || null : t.end_date);
  let settings = readSettings(t);
  if (b.settings && typeof b.settings === 'object') {
    const keepSlug = settings.publicSlug;
    const keepTR = settings.teamReport; // 審判用リンクは専用の操作でだけ変える
    settings = { ...settings, ...b.settings };
    if (keepTR) settings.teamReport = keepTR; else delete settings.teamReport;
    // 一般公開用のID：サーバーで決める（画面からは変えられない）。一度決めたら変えない
    settings.publicSlug = keepSlug;
    if (b.settings.publicListing !== undefined) settings.publicListing = b.settings.publicListing === true;
    if (settings.publicListing && !settings.publicSlug) settings.publicSlug = randomSlug(16);
    if (!settings.publicSlug) delete settings.publicSlug;
    // 会場の郵便番号・住所（保護者の画面の地図のリンク・要項に使う）
    if (b.settings.venueZip !== undefined) {
      const z = String(b.settings.venueZip || '').normalize('NFKC').replace(/[^0-9]/g, '');
      if (z && z.length !== 7) fail(400, '郵便番号は7桁の数字で入力してください（例：123-4567）');
      if (z) settings.venueZip = `${z.slice(0, 3)}-${z.slice(3)}`; else delete settings.venueZip;
    }
    if (b.settings.venueAddress !== undefined) {
      const a = clip(String(b.settings.venueAddress || '').replace(/[\r\n]+/g, ' '), 120);
      if (a) settings.venueAddress = a; else delete settings.venueAddress;
    }
    // LINEのオープンチャットのURL（保護者の画面にボタンを出す）
    if (b.settings.openChat !== undefined) {
      const u = String(b.settings.openChat || '').trim();
      if (!u) delete settings.openChat;
      else if (!okOpenChat(u)) fail(400, 'オープンチャットのURLは https://line.me/ で始まるものを入れてください');
      else settings.openChat = u;
    }
    // 作り方（かんたん／多機能）。切り替えてもデータは消さない（画面に出す機能が変わるだけ）
    if (b.settings.mode !== undefined) { if (b.settings.mode === 'simple') settings.mode = 'simple'; else delete settings.mode; }
    if (JSON.stringify(settings).length > 300_000) fail(400, '要項の文章が長すぎます');
  }
  await db.prepare('UPDATE tournaments SET name = ?, date = ?, end_date = ?, venue = ?, logo = ?, show_logo = ?, status = ?, settings = ? WHERE id = ?')
    .bind(next.name, next.date, next.end_date, next.venue, next.logo, next.show_logo, next.status, JSON.stringify(settings), t.id).run();
  const oldDates = tournamentDates(t);
  const newDates = tournamentDates({ date: next.date, end_date: next.end_date });
  if (JSON.stringify(oldDates) !== JSON.stringify(newDates)) {
    const cats = (await db.prepare('SELECT * FROM categories WHERE tournament_id = ?').bind(t.id).all()).results;
    const stmts = [];
    for (const c of cats) {
      const cfg = normalizeConfig(JSON.parse(c.config));
      const had = cfg.dayDates.length ? cfg.dayDates : oldDates.slice(0, cfg.dayCount);
      // 全日程に出ていたカテゴリは新しい全日程に、それ以外は期間内の日だけ残す（ずれた分は同じ日目に置き換える）
      let dates = JSON.stringify(had) === JSON.stringify(oldDates) ? newDates
        : had.map((d) => (newDates.includes(d) ? d : newDates[oldDates.indexOf(d)])).filter(Boolean);
      dates = [...new Set(dates)].sort();
      if (!dates.length && newDates.length) dates = [newDates[0]];
      stmts.push(db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify({ ...cfg, dayDates: dates, dayCount: Math.max(1, dates.length) }), c.id));
    }
    if (stmts.length) await batchAll(db, stmts);
  }
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

route('POST', '/api/admin/tournaments/:id/pin', async ({ db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const pin = randomPin();
  await db.prepare('UPDATE tournaments SET pin = ?, pin_version = pin_version + 1 WHERE id = ?').bind(pin, t.id).run();
  return json({ pin });
}, 'admin');

route('DELETE', '/api/admin/tournaments/:id', async ({ db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  await deleteTournamentData(db, t);
  return json({ ok: true });
}, 'admin');

// 大会と、その大会だけのデータを削除する（発行した領収書の控えは残す）
async function deleteTournamentData(db, t) {
  const cats = (await db.prepare('SELECT id FROM categories WHERE tournament_id = ?').bind(t.id).all()).results;
  const stmts = [];
  for (const c of cats) {
    stmts.push(db.prepare('DELETE FROM match_officials WHERE match_id IN (SELECT id FROM matches WHERE category_id = ?)').bind(c.id));
    stmts.push(db.prepare('DELETE FROM matches WHERE category_id = ?').bind(c.id));
    stmts.push(db.prepare('DELETE FROM teams WHERE category_id = ?').bind(c.id));
  }
  stmts.push(db.prepare('DELETE FROM sponsor_clicks WHERE sponsor_id IN (SELECT id FROM sponsors WHERE tournament_id = ?)').bind(t.id));
  stmts.push(db.prepare('DELETE FROM sponsors WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM lost_items WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM notices WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM closing_checks WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM report_links WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM team_reporters WHERE tournament_id = ?').bind(t.id));
  // 参加費の記録は消すが、発行した領収書の控え（receipts）は会計の記録として残す
  stmts.push(db.prepare('DELETE FROM fees WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM fee_settings WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM assets WHERE owner = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM categories WHERE tournament_id = ?').bind(t.id));
  stmts.push(db.prepare('DELETE FROM tournaments WHERE id = ?').bind(t.id));
  await batchAll(db, stmts);
}

// ---------- 管理者: カテゴリ ----------

const editable = (t) => t.status === 'draft' || t.status === 'published';
// 公開中・開催中・終了の大会では、設定・チーム・日程をロックする（誤操作防止）。
// 管理者が画面で「ロックを一時解除」した操作だけ ?unlock=1 を付けて受け付ける
const LOCKED_MSG = '公開中の大会のため、設定・チーム・日程はロックされています。変更する場合は、画面上部の「ロックを一時解除」を押してから操作してください';
const mustUnlocked = (t, url) => { if (t.status !== 'draft' && url.searchParams.get('unlock') !== '1') fail(423, LOCKED_MSG); };
const mustBeEditable = (t) => { if (!editable(t)) fail(409, '開催中・終了した大会では組み合わせを変更できません。大会の状態を「準備中」に戻してください'); };

route('POST', '/api/admin/tournaments/:id/categories', async ({ req, env, db, params, user, url }) => {
  const t = await getTournament(db, params.id, user);
  mustUnlocked(t, url);
  const b = await body(req);
  const dates = tournamentDates(t);
  const given = b.config || {};
  const cfg = normalizeConfig({ ...given, dayDates: Array.isArray(given.dayDates) && given.dayDates.length ? given.dayDates : Number(given.dayCount) > 1 ? [] : dates });
  const count = await db.prepare('SELECT COUNT(*) AS n FROM categories WHERE tournament_id = ?').bind(t.id).first();
  // 1つの大会にカテゴリ（学年）は1つ（INFINITY用・販売用とも。すでに複数ある大会はそのまま使える）
  if (count.n >= 1) fail(409, CAT_MSG, { code: 'one_category', what: 'categories' });
  const id = uid();
  await db.prepare('INSERT INTO categories (id, tournament_id, name, sort, config, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, t.id, String(b.name || 'U12'), count.n, JSON.stringify(cfg), now()).run();
  await bump(db, t.id);
  return json({ id });
}, 'admin');

const TIMING_KEYS = ['startTime', 'periods', 'halfMinutes', 'halftimeMinutes', 'intervalMinutes', 'koGapMinutes', 'lunchEnabled', 'lunchStart', 'lunchMinutes', 'extraDays', 'koTiming'];

route('PATCH', '/api/admin/categories/:cid', async ({ req, db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  mustUnlocked(t, url);
  const b = await body(req);
  const cfg = normalizeConfig({ ...c.config, ...(b.config || {}) });
  if (cfg.courts < c.config.courts) {
    const used = await db.prepare('SELECT MAX(court) AS mx FROM matches WHERE category_id = ?').bind(c.id).first();
    if (used && used.mx != null && used.mx >= cfg.courts) {
      fail(409, `日程で${used.mx + 1}面目のコートを使っているため、コート数を${cfg.courts}面に減らせません。「組み分け・日程」で日程を作り直すか、試合を移動してから変更してください`);
    }
  }
  await db.prepare('UPDATE categories SET name = ?, config = ? WHERE id = ?').bind(b.name ? clip(b.name, 20) : c.name, JSON.stringify(cfg), c.id).run();
  // 準備中なら、開始時刻などの変更を全コートの全試合へ一括反映
  const timingChanged = TIMING_KEYS.some((k) => JSON.stringify(cfg[k]) !== JSON.stringify(c.config[k]));
  if (timingChanged && editable(t) && !b.keepTimes) {
    const { matches } = await loadCategoryData(db, c.id);
    applyTimes(cfg, matches);
    await batchAll(db, matches.map((m) => db.prepare('UPDATE matches SET start_min = ?, session = ?, time_changed = 0 WHERE id = ?').bind(m.start_min, m.session, m.id)));
  }
  await syncKnockout(db, { ...c, config: cfg });
  await bump(db, t.id);
  return json({ ok: true, retimed: timingChanged && editable(t) && !b.keepTimes, timingChanged });
}, 'admin');

route('DELETE', '/api/admin/categories/:cid', async ({ db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  mustUnlocked(await getTournament(db, c.tournament_id, user), url);
  await batchAll(db, [
    db.prepare('DELETE FROM matches WHERE category_id = ?').bind(c.id),
    db.prepare('DELETE FROM teams WHERE category_id = ?').bind(c.id),
    db.prepare('DELETE FROM categories WHERE id = ?').bind(c.id),
  ]);
  await bump(db, c.tournament_id);
  return json({ ok: true });
}, 'admin');

// ---------- 管理者: チーム ----------

route('POST', '/api/admin/categories/:cid/teams', async ({ req, env, db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  mustUnlocked(await getTournament(db, c.tournament_id, user), url);
  const b = await body(req);
  const list = (Array.isArray(b.teams) ? b.teams : [b]).slice(0, 200);
  const count = await db.prepare('SELECT COUNT(*) AS n FROM teams WHERE category_id = ?').bind(c.id).first();
  mustTeamRoom(env, user, count.n, list.filter((x) => x && clip(x.name, 60)).length);
  const stmts = [];
  let created = 0;
  for (const [i, x] of list.entries()) {
    const name = clip(x.name, 60);
    if (!name) continue;
    const short = x.short_name ? clip(x.short_name, 20) : null;
    const club = x.club ? clip(x.club, 60) : null;
    const pref = x.prefecture ? clip(x.prefecture, 12) : null;
    let mid = x.master_id ? String(x.master_id) : null;
    if (mid && masterOwners(env, user) && !masterVisible(masterOwners(env, user), await db.prepare('SELECT owner_id FROM team_master WHERE id = ?').bind(mid).first())) mid = null;
    // マスタに無いチーム：マスタにも登録する（同じ名前・都道府県がすでにあれば、それを使う）
    if (!mid && x.newMaster && ['super', 'region'].includes(user.role)) {
      const mname = clip(x.master_name || name, 60);
      const mpref = x.master_prefecture !== undefined ? (x.master_prefecture ? clip(x.master_prefecture, 12) : null) : pref;
      mid = await findMaster(db, mname, mpref, masterOwners(env, user));
      if (!mid) {
        mid = uid();
        await db.prepare('INSERT INTO team_master (id, name, short_name, prefecture, logo, norm, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(mid, mname, x.master_short_name ? clip(x.master_short_name, 20) : null, mpref, checkLogo(x.logo), normKey(mname), ownerOf(user), now(), now()).run();
        created++;
      }
    }
    if (mid) {
      // ロゴはマスタから写す（あとでマスタのロゴを変えても、この大会の表示は変わらない）
      stmts.push(db.prepare(`INSERT INTO teams (id, category_id, name, short_name, club, logo, sort, prefecture, master_id)
        SELECT ?, ?, ?, ?, ?, COALESCE(?, logo), ?, COALESCE(?, prefecture), id FROM team_master WHERE id = ?`)
        .bind(uid(), c.id, name, short, club, x.logo ? checkLogo(x.logo) : null, count.n + i, pref, mid));
    } else {
      stmts.push(db.prepare('INSERT INTO teams (id, category_id, name, short_name, club, logo, sort, prefecture) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), c.id, name, short, club, checkLogo(x.logo), count.n + i, pref));
    }
  }
  if (!stmts.length) fail(400, 'チーム名を入力してください');
  await batchAll(db, stmts);
  await bump(db, c.tournament_id);
  return json({ ok: true, added: stmts.length, masterCreated: created });
}, 'admin');

route('PATCH', '/api/admin/teams/:id', async ({ req, db, params, user }) => {
  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').bind(params.id).first();
  if (!team) fail(404, 'チームが見つかりません');
  await getCategory(db, team.category_id, user);
  const b = await body(req);
  await db.prepare('UPDATE teams SET name = ?, short_name = ?, club = ?, logo = ?, prefecture = ? WHERE id = ?').bind(
    b.name !== undefined ? clip(b.name, 60) || team.name : team.name,
    b.short_name !== undefined ? clip(b.short_name, 20) || null : team.short_name,
    b.club !== undefined ? clip(b.club, 60) || null : team.club,
    b.logo !== undefined ? checkLogo(b.logo) : team.logo,
    b.prefecture !== undefined ? clip(b.prefecture, 12) || null : team.prefecture ?? null,
    team.id,
  ).run();
  const c = await getCategory(db, team.category_id, user);
  await bump(db, c.tournament_id);
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/teams/:id', async ({ db, params, user, url }) => {
  const team = await db.prepare('SELECT * FROM teams WHERE id = ?').bind(params.id).first();
  if (!team) fail(404, 'チームが見つかりません');
  const c = await getCategory(db, team.category_id, user);
  const t = await getTournament(db, c.tournament_id, user);
  mustUnlocked(t, url);
  const used = await db.prepare('SELECT COUNT(*) AS n FROM matches WHERE category_id = ? AND (home_team_id = ? OR away_team_id = ?)').bind(c.id, team.id, team.id).first();
  if (used.n && !editable(t)) fail(409, '試合が組まれているチームは開催中に削除できません');
  await db.prepare('DELETE FROM teams WHERE id = ?').bind(team.id).run();
  if (used.n) await db.prepare('DELETE FROM matches WHERE category_id = ?').bind(c.id).run();
  await bump(db, t.id);
  return json({ ok: true, scheduleCleared: !!used.n });
}, 'admin');

// ---------- 管理者: チームマスタ（全国で1つ。次回以降の大会で使い回す） ----------
// 見る：全体管理者・地域管理者・閲覧専用／追加：全体管理者・地域管理者／変更・削除：全体管理者と、登録した地域管理者

const canEditMaster = (user, m) => isSuper(user) && !user.viewer || (user.role === 'region' && m.owner_id === user.id);
const mustMasterUser = (user) => { if (!['super', 'region'].includes(user.role)) fail(403, 'チームマスタは管理者だけが使えます'); };
// 販売用：チームマスタは団体ごと（ほかの団体のロゴや名前と混ざらないように）。全体管理者はすべてを見られる（集約）。
// MASTER_SHARED=1 にすると、全体管理者のマスタ（共通）も各団体が使える（変更はできない）
const masterOwners = (env, user) => {
  if (env.EDITION !== 'sales' || isSuper(user)) return null; // すべて
  const own = isStaffRole(user.role) ? user.parent_id || 'root' : user.id;
  if (own === 'root') return null;
  return env.MASTER_SHARED === '1' ? [own, 'root'] : [own];
};
const ownerIn = (owners, col = 'owner_id') => (owners ? { sql: ` AND ${col} IN (${owners.map(() => '?').join(', ')})`, binds: owners } : { sql: '', binds: [] });
const masterVisible = (owners, m) => !owners || (m && owners.includes(m.owner_id || 'root'));

// 同じ名前（表記ゆれを除く）・同じ都道府県のマスタ。都道府県が片方しか無いときも同じとみなす
async function findMaster(db, name, pref, owners = null) {
  const sc = ownerIn(owners, "IFNULL(owner_id, 'root')");
  const rows = (await db.prepare(`SELECT id, prefecture FROM team_master WHERE norm = ?${sc.sql}`).bind(normKey(name), ...sc.binds).all()).results;
  const same = rows.filter((r) => (r.prefecture || null) === (pref || null));
  if (same.length) return same[0].id;
  const loose = rows.filter((r) => !pref || !r.prefecture);
  return loose.length === 1 ? loose[0].id : null;
}
async function getMaster(db, id) {
  const m = await db.prepare('SELECT * FROM team_master WHERE id = ?').bind(id).first();
  if (!m) fail(404, 'マスタのチームが見つかりません');
  return m;
}

route('GET', '/api/admin/team-master', async ({ env, db, user }) => {
  mustMasterUser(user);
  const sc = ownerIn(masterOwners(env, user), "IFNULL(m.owner_id, 'root')");
  const rows = (await db.prepare(`SELECT m.id, m.name, m.short_name, m.prefecture, m.owner_id, m.updated_at, length(m.logo) AS logo_len,
      (SELECT COUNT(*) FROM teams t WHERE t.master_id = m.id) AS uses, u.region AS owner_region, u.name AS owner_name
    FROM team_master m LEFT JOIN users u ON u.id = m.owner_id WHERE 1 = 1${sc.sql} ORDER BY m.prefecture, m.name`).bind(...sc.binds).all()).results;
  return json({ masters: rows.map(({ logo_len, owner_id, ...m }) => ({ ...m, owner: owner_id === 'root' || !owner_id ? (isSales(env) ? 'システム管理者' : '全体管理者') : m.owner_region || m.owner_name || '',
    has_logo: !!logo_len, logo_v: logo_len ? `${logo_len}-${(m.updated_at || '').slice(0, 19)}` : null, can_edit: canEditMaster(user, { owner_id }) })),
    canImport: isSuper(user) && !user.viewer });
}, 'admin');

route('GET', '/api/admin/team-master/:id/logo', async ({ env, db, params, user }) => {
  mustMasterUser(user);
  const m = await db.prepare('SELECT logo, owner_id FROM team_master WHERE id = ?').bind(params.id).first();
  if (!m || !m.logo || !masterVisible(masterOwners(env, user), m)) return new Response('見つかりません', { status: 404 });
  const r = await sponsorImageFromData(m.logo);
  r.headers.set('Cache-Control', 'private, max-age=86400');
  return r;
}, 'admin');

route('POST', '/api/admin/team-master', async ({ req, env, db, user }) => {
  mustMasterUser(user);
  const b = await body(req);
  const name = clip(b.name, 60);
  if (!name) fail(400, 'チーム名を入力してください');
  const pref = b.prefecture ? clip(b.prefecture, 12) : null;
  const sc = ownerIn(masterOwners(env, user), "IFNULL(owner_id, 'root')");
  const dup = await db.prepare(`SELECT id FROM team_master WHERE norm = ? AND IFNULL(prefecture, '') = ?${sc.sql}`).bind(normKey(name), pref || '', ...sc.binds).first();
  if (dup) fail(409, '同じ名前・都道府県のチームがすでにマスタにあります');
  const id = uid();
  await db.prepare('INSERT INTO team_master (id, name, short_name, prefecture, logo, norm, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, name, b.short_name ? clip(b.short_name, 20) : null, pref, checkLogo(b.logo), normKey(name), ownerOf(user), now(), now()).run();
  return json({ ok: true, id });
}, 'admin');

route('PATCH', '/api/admin/team-master/:id', async ({ req, env, db, params, user }) => {
  mustMasterUser(user);
  const m = await getMaster(db, params.id);
  if (!canEditMaster(user, m)) fail(403, 'このチームは、登録した地域の管理者か全体管理者だけが変更できます');
  const b = await body(req);
  const name = b.name !== undefined ? clip(b.name, 60) || m.name : m.name;
  const pref = b.prefecture !== undefined ? clip(b.prefecture, 12) || null : m.prefecture;
  const sc = ownerIn(masterOwners(env, user), "IFNULL(owner_id, 'root')");
  const dup = await db.prepare(`SELECT id FROM team_master WHERE norm = ? AND IFNULL(prefecture, '') = ? AND id != ?${sc.sql}`).bind(normKey(name), pref || '', m.id, ...sc.binds).first();
  if (dup) fail(409, '同じ名前・都道府県のチームがすでにマスタにあります（重なっているときは「統合」を使ってください）');
  await db.prepare('UPDATE team_master SET name = ?, short_name = ?, prefecture = ?, logo = ?, norm = ?, updated_at = ? WHERE id = ?').bind(
    name, b.short_name !== undefined ? clip(b.short_name, 20) || null : m.short_name, pref,
    b.logo !== undefined ? checkLogo(b.logo) : m.logo, normKey(name), now(), m.id).run();
  return json({ ok: true });
}, 'admin');

// 削除：マスタからだけ消す（これまでの大会のチームはそのまま）
route('DELETE', '/api/admin/team-master/:id', async ({ db, params, user }) => {
  mustMasterUser(user);
  const m = await getMaster(db, params.id);
  if (!canEditMaster(user, m)) fail(403, 'このチームは、登録した地域の管理者か全体管理者だけが削除できます');
  await db.prepare('DELETE FROM team_master WHERE id = ?').bind(m.id).run();
  return json({ ok: true });
}, 'admin');

// 統合：二重に登録されたチームを1つにまとめる（消す側を使った大会のチームは、残す側を指すようにする）
route('POST', '/api/admin/team-master/:id/merge', async ({ req, env, db, params, user }) => {
  mustMasterUser(user);
  const m = await getMaster(db, params.id);
  if (!canEditMaster(user, m)) fail(403, 'このチームは、登録した地域の管理者か全体管理者だけが統合できます');
  const b = await body(req);
  const into = await getMaster(db, String(b.into || ''));
  if (!masterVisible(masterOwners(env, user), into)) fail(404, 'マスタのチームが見つかりません');
  if (into.id === m.id) fail(400, '同じチームは統合できません');
  await db.batch([
    db.prepare('UPDATE teams SET master_id = ? WHERE master_id = ?').bind(into.id, m.id),
    db.prepare('UPDATE team_master SET logo = COALESCE(logo, ?), short_name = COALESCE(short_name, ?), prefecture = COALESCE(prefecture, ?), updated_at = ? WHERE id = ?')
      .bind(m.logo, m.short_name, m.prefecture, now(), into.id),
    db.prepare('DELETE FROM team_master WHERE id = ?').bind(m.id),
  ]);
  return json({ ok: true });
}, 'admin');

// これまでの大会のチームからマスタを作る（全体管理者だけ。何度押しても、すでにあるチームは増えない。大会のチームは変えない）
route('POST', '/api/admin/team-master/import', async ({ db, user }) => {
  if (!isSuper(user) || user.viewer) fail(403, '全体管理者だけが使える機能です');
  const rows = (await db.prepare(`SELECT tm.id, tm.name, tm.short_name, tm.club, tm.prefecture, tm.category_id, tm.logo IS NOT NULL AS has_logo, x.owner_id
    FROM teams tm JOIN categories c ON c.id = tm.category_id JOIN tournaments x ON x.id = c.tournament_id ORDER BY x.date DESC, x.created_at DESC`).all()).results;
  // 同じカテゴリに「さくらFC A」「さくらFC B」のような兄弟チームがあれば、クラブ名「さくらFC」としてまとめる
  const sib = {};
  for (const r of rows) {
    const p = splitPref(r.name);
    r.base = p.name; r.pref = r.prefecture || p.pref;
    const st = stripSuffix(r.base);
    if (st) { const k = `${r.category_id}|${normKey(st)}`; (sib[k] = sib[k] || []).push(r); r.stripped = st; }
  }
  const groups = new Map();
  for (const r of rows) {
    let nm = r.base;
    if (r.club && normKey(r.base).startsWith(normKey(r.club))) nm = r.club;
    else if (r.stripped && sib[`${r.category_id}|${normKey(r.stripped)}`].length > 1) nm = r.stripped;
    const key = `${normKey(nm)}|${r.pref || ''}`;
    if (!normKey(nm)) continue;
    const g = groups.get(key);
    if (!g) groups.set(key, { name: nm, pref: r.pref, rep: r, short: nm === r.base ? r.short_name : null });
    else if (!g.rep.has_logo && r.has_logo) g.rep = r; // 新しい大会を優先しつつ、ロゴがあるチームを選ぶ
  }
  const have = new Set((await db.prepare('SELECT norm, prefecture FROM team_master').all()).results.map((r) => `${r.norm}|${r.prefecture || ''}`));
  const stmts = [];
  for (const [key, g] of groups) {
    if (have.has(key)) continue;
    stmts.push(db.prepare(`INSERT INTO team_master (id, name, short_name, prefecture, logo, norm, owner_id, created_at, updated_at)
      SELECT ?, ?, ?, ?, logo, ?, ?, ?, ? FROM teams WHERE id = ?`).bind(uid(), clip(g.name, 60), g.short ? clip(g.short, 20) : null, g.pref || null, normKey(g.name), g.rep.owner_id || 'root', now(), now(), g.rep.id));
  }
  await batchAll(db, stmts, 50);
  return json({ ok: true, added: stmts.length, skipped: groups.size - stmts.length });
}, 'admin');

// ---------- 大会のチーム → チームマスタへの反映（ロゴ・都道府県）----------
// 大会のチームとマスタを並べて違いを出す。マスタが空ならその分を埋める候補、両方にあって違うなら「どちらを残すか」を選んでもらう
// 大会のチームのデータは変えない（マスタだけを、選んだ項目だけ書き換える）
async function masterDiffRows(db, tournamentId, user, owners = null) {
  const teams = (await db.prepare(`SELECT tm.id, tm.name, tm.club, tm.prefecture, tm.master_id, tm.logo, c.name AS cat_name
    FROM teams tm JOIN categories c ON c.id = tm.category_id WHERE c.tournament_id = ? ORDER BY c.sort, c.created_at, tm.name`).bind(tournamentId).all()).results;
  const msc = ownerIn(owners, "IFNULL(owner_id, 'root')");
  const masters = (await db.prepare(`SELECT id, name, norm, prefecture, logo, owner_id, updated_at FROM team_master WHERE 1 = 1${msc.sql}`).bind(...msc.binds).all()).results;
  const byId = new Map(masters.map((m) => [m.id, m]));
  const byNorm = new Map();
  for (const m of masters) (byNorm.get(m.norm) || byNorm.set(m.norm, []).get(m.norm)).push(m);
  const out = [];
  const seen = new Set();
  for (const t of teams) {
    const p = splitPref(t.name);
    const pref = t.prefecture || p.pref || null;
    // A・B の印は、はっきりした書き方（空白のあとのA、(A)、①、Aチーム）のときだけ外す（「…FC」の「C」を外さないように）
    const sm = p.name.match(/^(.+?)(?:[\s\u3000]+[A-EＡ-Ｅ]|\s*[（(][A-EＡ-Ｅ①-⑳][)）]|\s*[①-⑳]|\s*[A-EＡ-Ｅ]\s*チーム)$/);
    const base = sm && normKey(sm[1]).length >= 2 ? sm[1].trim() : p.name;
    let m = t.master_id ? byId.get(t.master_id) : null;
    if (!m) {
      const cands = [...(byNorm.get(normKey(t.club || '')) || []), ...(byNorm.get(normKey(p.name)) || []), ...(byNorm.get(normKey(base)) || []), ...(byNorm.get(normKey(stripSuffix(p.name) || '')) || [])];
      m = cands.find((x) => (x.prefecture || '') === (pref || '')) || cands.find((x) => !x.prefecture || !pref) || null;
    }
    const key = m ? m.id : `new:${normKey(base)}|${pref || ''}`;
    if (seen.has(key)) continue; // A・Bチームなど、同じマスタは1回だけ
    seen.add(key);
    const row = { team_id: t.id, team_name: t.name, category: t.cat_name, team_pref: pref, team_has_logo: !!t.logo, master: null, logo: null, pref: null };
    if (m) {
      row.master = { id: m.id, name: m.name, prefecture: m.prefecture, has_logo: !!m.logo, logo_v: m.logo ? `${m.logo.length}-${(m.updated_at || '').slice(0, 19)}` : null, can_edit: canEditMaster(user, m) };
      if (t.logo && !m.logo) row.logo = 'fill';
      else if (t.logo && m.logo && t.logo !== m.logo) row.logo = 'differ';
      if (pref && !m.prefecture) row.pref = 'fill';
      else if (pref && m.prefecture && normPref(pref) !== normPref(m.prefecture)) row.pref = 'differ';
      if (!row.logo && !row.pref) continue; // 違いが無いものは出さない
    } else {
      row.new_name = (t.club && normKey(p.name).startsWith(normKey(t.club))) ? t.club : base;
    }
    out.push(row);
  }
  return out;
}

route('GET', '/api/admin/tournaments/:id/master-diff', async ({ env, db, params, user }) => {
  mustMasterUser(user);
  const t = await getTournament(db, params.id, user);
  return json({ rows: await masterDiffRows(db, t.id, user, masterOwners(env, user)) });
}, 'admin');

route('POST', '/api/admin/tournaments/:id/master-sync', async ({ env, db, params, req, user }) => {
  mustMasterUser(user);
  if (user.viewer) fail(403, '閲覧専用のアカウントでは変更できません');
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const want = new Map((Array.isArray(b.items) ? b.items : []).slice(0, 500).map((x) => [String(x.team_id), x]));
  const owners = masterOwners(env, user);
  const osc = ownerIn(owners, "IFNULL(owner_id, 'root')");
  const rows = await masterDiffRows(db, t.id, user, owners);
  const stmts = [];
  let updated = 0, created = 0, skipped = 0;
  for (const r of rows) {
    const w = want.get(r.team_id);
    if (!w) continue;
    const team = await db.prepare('SELECT logo FROM teams WHERE id = ?').bind(r.team_id).first();
    if (r.master) {
      if (!r.master.can_edit) { skipped++; continue; }
      const sets = [], vals = [];
      if (w.logo && r.logo && team && team.logo) { sets.push('logo = ?'); vals.push(team.logo); }
      if (w.pref && r.pref && r.team_pref) { sets.push('prefecture = ?'); vals.push(clip(r.team_pref, 12)); }
      if (!sets.length) continue;
      if (w.pref && r.pref) {
        const dup = await db.prepare(`SELECT id FROM team_master WHERE norm = (SELECT norm FROM team_master WHERE id = ?) AND IFNULL(prefecture, '') = ? AND id != ?${osc.sql}`).bind(r.master.id, r.team_pref || '', r.master.id, ...osc.binds).first();
        if (dup) { skipped++; continue; }
      }
      stmts.push(db.prepare(`UPDATE team_master SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, now(), r.master.id));
      updated++;
    } else if (w.create) {
      const name = clip(r.new_name, 60);
      if (!normKey(name)) continue;
      const dup = await db.prepare(`SELECT id FROM team_master WHERE norm = ? AND IFNULL(prefecture, '') = ?${osc.sql}`).bind(normKey(name), r.team_pref || '', ...osc.binds).first();
      if (dup) { skipped++; continue; }
      stmts.push(db.prepare('INSERT INTO team_master (id, name, short_name, prefecture, logo, norm, owner_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), name, r.team_pref || null, team ? team.logo : null, normKey(name), ownerOf(user), now(), now()));
      created++;
    }
  }
  await batchAll(db, stmts, 50);
  return json({ ok: true, updated, created, skipped });
}, 'admin');

// ---------- 管理者: 組み分け・日程 ----------

route('POST', '/api/admin/categories/:cid/grouping', async ({ db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  mustUnlocked(await getTournament(db, c.tournament_id, user), url);
  const { teams } = await loadCategoryData(db, c.id);
  if (c.config.format === 'knockout') {
    return json({ order: shuffle(teams.map((x) => x.id)), warnings: [] });
  }
  if (teams.length < c.config.groups * 2) fail(400, `${c.config.groups}組に分けるには ${c.config.groups * 2} チーム以上が必要です`);
  return json(assignGroups(teams, { groups: c.config.groups, ...c.config.grouping }));
}, 'admin');

// 日程を削除する（チームと組み分けは残す）。結果が入っている場合は force が必要
route('DELETE', '/api/admin/categories/:cid/schedule', async ({ req, db, params, url, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  mustUnlocked(t, url);
  mustBeEditable(t);
  const n = await db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status != 'none' THEN 1 ELSE 0 END) AS results FROM matches WHERE category_id = ?").bind(c.id).first();
  if (!n.total) return json({ ok: true, deleted: 0 });
  if (n.results && url.searchParams.get('force') !== '1') fail(409, `結果が入っている試合が${n.results}試合あります`);
  const cfg = { ...c.config, dayBreakSlots: [], lottery: {} };
  await db.batch([
    db.prepare('DELETE FROM matches WHERE category_id = ?').bind(c.id),
    db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify(cfg), c.id),
  ]);
  await bump(db, t.id);
  return json({ ok: true, deleted: n.total });
}, 'admin');

route('POST', '/api/admin/categories/:cid/generate', async ({ req, db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  mustUnlocked(t, url);
  mustBeEditable(t);
  const b = await body(req);
  const { teams } = await loadCategoryData(db, c.id);
  const assign = b.assignment || {};
  const ts = teams.map((x) => ({ ...x, group_label: c.config.format === 'knockout' ? null : assign[x.id] || x.group_label }));
  const res = generateCategory(c.config, ts, b.order);
  if (res.error) fail(400, res.error);
  const names = Object.fromEntries(teams.map((x) => [x.id, x.name]));
  const matches = res.matches.map((m) => ({ ...m, id: uid(), status: 'none' }));
  const dayBreakSlots = res.dayBreakSlots || [];
  const warnings = [...(res.warnings || []), ...scheduleWarnings({ ...c.config, dayBreakSlots }, matches, (id) => names[id] || '未定')];
  if (b.dryRun) return json({ matches, warnings, dayBreakSlots });

  const stmts = [db.prepare('DELETE FROM matches WHERE category_id = ?').bind(c.id)];
  for (const x of ts) stmts.push(db.prepare('UPDATE teams SET group_label = ? WHERE id = ?').bind(x.group_label, x.id));
  for (const m of matches) {
    stmts.push(db.prepare(`INSERT INTO matches (id, category_id, stage, group_label, round, code, label, slot, court, start_min, session,
      home_team_id, away_team_id, home_ref, away_ref, place_w, place_l, status, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', 1)`)
      .bind(m.id, c.id, m.stage, m.group_label ?? null, m.round ?? null, m.code ?? null, m.label, m.slot, m.court, m.start_min, m.session,
        m.home_team_id ?? null, m.away_team_id ?? null, m.home_ref ? JSON.stringify(m.home_ref) : null, m.away_ref ? JSON.stringify(m.away_ref) : null,
        m.place_w ?? null, m.place_l ?? null));
  }
  // 組み分けが変わったら抽選結果はリセット
  const cfg = { ...c.config, lottery: {}, dayBreakSlots };
  stmts.push(db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify(cfg), c.id));
  await batchAll(db, stmts);
  await bump(db, t.id);
  return json({ ok: true, warnings });
}, 'admin');

// 試合を別の枠・コートへ移動（移動先に試合があれば入れ替え）
route('POST', '/api/admin/categories/:cid/move', async ({ req, db, params, user, url }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  const b = await body(req);
  if (t.status === 'live' || isStaffRole(user.role)) return liveSwap(db, c, t, b);
  mustUnlocked(t, url);
  mustBeEditable(t);
  const { matches } = await loadCategoryData(db, c.id);
  const m = matches.find((x) => x.id === b.matchId);
  if (!m) fail(404, '試合が見つかりません');
  const slot = Math.max(0, Math.trunc(Number(b.slot)));
  const court = Math.trunc(Number(b.court));
  if (court < 0 || court >= c.config.courts) fail(400, 'コートの指定が正しくありません');
  const { teams } = await loadCategoryData(db, c.id);
  const before = snapshotMatches(matches);
  const other = matches.find((x) => x.slot === slot && x.court === court && x.id !== m.id);
  if (other) { other.slot = m.slot; other.court = m.court; }
  m.slot = slot; m.court = court;
  applyTimes(c.config, matches);
  const label = `試合の入れ替え（${m.label}${other ? ` ⇄ ${other.label}` : ''}）`;
  await saveMatchChanges(db, c, label, before, matches);
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// 節の番号を時刻の順にそろえる（入れ替え済みの日程用。変更前を保存して元に戻せる）
route('POST', '/api/admin/categories/:cid/renumber', async ({ db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  const { teams, matches } = await loadCategoryData(db, c.id);
  const before = snapshotMatches(matches);
  renumberLeague(matches, teams);
  const n = await saveMatchChanges(db, c, '節の番号を時刻の順にそろえる', before, matches);
  if (n) await bump(db, t.id);
  return json({ ok: true, changed: n });
}, 'admin');

// 試合の左右（ホーム・アウェイ）を入れ替える。チーム・参照・得点・PKも一緒に入れ替えるので、勝敗・順位は変わらない
const FLIP_SQL = 'UPDATE matches SET home_team_id = away_team_id, away_team_id = home_team_id, home_ref = away_ref, away_ref = home_ref, home_score = away_score, away_score = home_score, home_pk = away_pk, away_pk = home_pk WHERE id = ? AND category_id = ?';
async function saveFlips(db, c, label, ids) {
  if (!ids.length) return 0;
  const snap = { flips: ids, matches: [], dayBreakSlots: c.config.dayBreakSlots || [], config: null };
  const stmts = [db.prepare('INSERT INTO time_history (id, category_id, label, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), c.id, label, JSON.stringify(snap), now())];
  for (const id of ids) stmts.push(db.prepare(FLIP_SQL).bind(id, c.id));
  await batchAll(db, stmts);
  await db.prepare('DELETE FROM time_history WHERE category_id = ? AND id NOT IN (SELECT id FROM time_history WHERE category_id = ? ORDER BY created_at DESC LIMIT 20)').bind(c.id, c.id).run();
  return ids.length;
}

// 1試合の左右を入れ替える（タップで反対に）
route('POST', '/api/admin/matches/:id/flip', async ({ db, params, user }) => {
  const { m, c, t } = await getMatchCtx(db, params.id, user);
  if (user.role === 'scorer') fail(403, '左右の入れ替えは大会の管理者・大会運営者が行います');
  await saveFlips(db, c, `左右の入れ替え（${m.label}）`, [m.id]);
  await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// 「左側のチームが審判」の方式で、左側（審判）の担当が均等になるように左右をそろえる
route('POST', '/api/admin/categories/:cid/balance-left', async ({ db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  const { matches } = await loadCategoryData(db, c.id);
  const list = matches.filter((m) => m.home_team_id && m.away_team_id)
    .sort((a, b) => a.slot - b.slot || a.court - b.court || String(a.code || a.id).localeCompare(String(b.code || b.id)));
  const duty = {}, played = {}, flips = [];
  for (const m of list) {
    const hId = m.home_team_id, aId = m.away_team_id;
    const defH = (duty[hId] || 0) - (played[hId] || 0) / 2;
    const defA = (duty[aId] || 0) - (played[aId] || 0) / 2;
    let side;
    // 迷ったとき（担当の少なさが同じとき）は、今の左右のまま（何度そろえても結果が変わらない）
    if (defH < defA) side = 'home'; else if (defA < defH) side = 'away'; else side = 'home';
    const ref = side === 'home' ? hId : aId;
    duty[ref] = (duty[ref] || 0) + 1; played[hId] = (played[hId] || 0) + 1; played[aId] = (played[aId] || 0) + 1;
    if (side === 'away') flips.push(m.id); // 審判にしたいチームが右側なら、左右を入れ替えて左側にする
  }
  const n = await saveFlips(db, c, '左側の審判が均等になるように左右をそろえる', flips);
  if (n) { await syncKnockout(db, c); await bump(db, t.id); }
  return json({ ok: true, changed: n });
}, 'admin');

// 当日の組み合わせの入れ替え：まだ行っていない試合どうしの時刻・コートだけを入れ替える（ほかの試合の時刻は変えない）
async function liveSwap(db, c, t, b) {
  const { teams, matches } = await loadCategoryData(db, c.id);
  const m = matches.find((x) => x.id === b.matchId);
  if (!m) fail(404, '試合が見つかりません');
  const slot = Math.max(0, Math.trunc(Number(b.slot)));
  const court = Math.trunc(Number(b.court));
  if (court < 0 || court >= c.config.courts) fail(400, 'コートの指定が正しくありません');
  const other = matches.find((x) => x.slot === slot && x.court === court && x.id !== m.id);
  if (m.status !== 'none' || (other && other.status !== 'none')) fail(409, '結果が入った試合は入れ替えられません（まだ行っていない試合どうしだけ入れ替えられます）');
  const before = snapshotMatches(matches);
  if (other) {
    const tmp = { slot: m.slot, court: m.court, start_min: m.start_min, session: m.session };
    Object.assign(m, { slot: other.slot, court: other.court, start_min: other.start_min, session: other.session, time_changed: 1 });
    Object.assign(other, { ...tmp, time_changed: 1 });
  } else {
    const same = matches.find((x) => x.slot === slot && x.id !== m.id);
    if (!same) fail(409, '移動先の時刻が分かりません。試合が入っている枠と入れ替えてください');
    Object.assign(m, { slot, court, start_min: same.start_min, session: same.session, time_changed: 1 });
  }
  await saveMatchChanges(db, c, `試合の入れ替え（${m.label}${other ? ` ⇄ ${other.label}` : ''}）`, before, matches);
  await bump(db, t.id);
  return json({ ok: true, live: true });
}

// ---------- 当日の棄権・キャンセル ----------
// 棄権したチームのまだ行っていない試合を、相手チームの不戦勝として確定する。
// 棄権したチームは大会の設定（settings.withdrawn）に記録し、後で決まるトーナメントの試合にも自動で反映する
const withdrawnOf = (settings, cid) => ((settings.withdrawn || {})[cid] || []);
// 棄権したチームには順位の数字を付けない（順位表・最終順位では「棄権」と出し、最終順位では一番後ろに回す）。
// 勝ち上がりの計算（standings.js）はそのまま。表示用のデータだけを差し替える
function withdrawnRanks(c, withdrawn) {
  if (!withdrawn.length) return { withdrawn_teams: withdrawn };
  const wd = new Set(withdrawn);
  const mark = (r) => (wd.has(r.teamId) ? { ...r, rank: '棄権', withdrawn: true } : r);
  const standings = Object.fromEntries(Object.entries(c.standings || {}).map(([g, st]) => [g, { ...st, rows: (st.rows || []).map(mark) }]));
  const fr = c.finalRanking || [];
  const finalRanking = [...fr.filter((r) => !wd.has(r.teamId)), ...fr.filter((r) => wd.has(r.teamId)).map(mark)];
  return { withdrawn_teams: withdrawn, standings, finalRanking };
}
// 棄権したチームのうち、空いた試合を「トレーニングマッチ（TM）」として表示するチーム（順位は不戦勝のまま）
const tmOf = (settings, cid) => ((settings.tm || {})[cid] || []);
// TMの相手（試合ID → 相手チーム名）。そのカテゴリの試合の分だけ出す
const tmOppOf = (settings, matches) => Object.fromEntries(matches.filter((m) => (settings.tmOpp || {})[m.id]).map((m) => [m.id, settings.tmOpp[m.id]]));
function forfeitPlan(c, matches, withdrawn, onlyTeam) {
  const [w, l] = c.config.forfeitScore || [3, 0];
  const out = [];
  for (const m of matches) {
    if (m.status === 'confirmed' || !m.home_team_id || !m.away_team_id) continue;
    const hW = withdrawn.includes(m.home_team_id), aW = withdrawn.includes(m.away_team_id);
    if (hW === aW) continue; // 両チームとも棄権・どちらも棄権でない試合は対象外
    if (onlyTeam && m.home_team_id !== onlyTeam && m.away_team_id !== onlyTeam) continue;
    const winner = hW ? 'away' : 'home';
    out.push({ m, forfeit: winner, home: winner === 'home' ? w : l, away: winner === 'home' ? l : w, team: hW ? m.home_team_id : m.away_team_id });
  }
  return out;
}
const forfeitStmt = (db, x, by) => db.prepare(`UPDATE matches SET home_score = ?, away_score = ?, home_pk = NULL, away_pk = NULL, forfeit = ?, status = 'confirmed',
  updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ?`).bind(x.home, x.away, x.forfeit, by, now(), x.m.id);

route('POST', '/api/admin/categories/:cid/withdraw', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  if (user.role === 'scorer') fail(403, '棄権の登録は大会の管理者・大会運営者が行います');
  const b = await body(req);
  const { teams, matches } = await loadCategoryData(db, c.id);
  const team = teams.find((x) => x.id === b.teamId);
  if (!team) fail(404, 'チームが見つかりません');
  const settings = readSettings(t);
  const list = withdrawnOf(settings, c.id);
  if (list.includes(team.id) && !b.dryRun) fail(409, 'このチームはすでに棄権として登録されています');
  const plan = forfeitPlan(c, matches, [...list, team.id], team.id);
  const names = Object.fromEntries(teams.map((x) => [x.id, x.name]));
  const preview = plan.map((x) => ({ id: x.m.id, label: x.m.label, start_min: x.m.start_min, court: x.m.court,
    home: names[x.m.home_team_id], away: names[x.m.away_team_id], home_score: x.home, away_score: x.away, status: x.m.status }));
  if (b.dryRun) return json({ team: team.name, changes: preview });
  const by = `棄権（${team.name}）`;
  const snap = { results: plan.map((x) => ({ id: x.m.id, home_score: x.m.home_score, away_score: x.m.away_score, home_pk: x.m.home_pk, away_pk: x.m.away_pk,
    forfeit: x.m.forfeit, status: x.m.status, updated_by: x.m.updated_by })), withdraw: { teamId: team.id, by }, matches: [], dayBreakSlots: c.config.dayBreakSlots || [], config: null };
  const next = { ...(settings.withdrawn || {}), [c.id]: [...list, team.id] };
  await batchAll(db, [
    db.prepare('INSERT INTO time_history (id, category_id, label, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), c.id, `${team.name}の棄権`, JSON.stringify(snap), now()),
    db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...settings, withdrawn: next,
      tm: { ...(settings.tm || {}), [c.id]: b.tm ? [...tmOf(settings, c.id).filter((x) => x !== team.id), team.id] : tmOf(settings, c.id).filter((x) => x !== team.id) } }), t.id),
    ...plan.map((x) => forfeitStmt(db, x, by)),
  ]);
  await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true, changed: plan.length });
}, 'admin');

// 棄権したチームの空いた試合を、トレーニングマッチ（TM）として表示する・やめる（結果・順位は変えない）
route('POST', '/api/admin/categories/:cid/tm', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  if (user.role === 'scorer') fail(403, 'TMの設定は大会の管理者・大会運営者が行います');
  const b = await body(req);
  const settings = readSettings(t);
  if (!withdrawnOf(settings, c.id).includes(b.teamId)) fail(400, '棄権として登録したチームだけをTMにできます');
  const list = tmOf(settings, c.id).filter((x) => x !== b.teamId);
  await db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...settings, tm: { ...(settings.tm || {}), [c.id]: b.on ? [...list, b.teamId] : list } }), t.id).run();
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// ----- エキシビジョン・余興の枠と、空いたコートのトレーニングマッチ（順位・日程には入らない） -----
// settings.events[カテゴリID] = [{ id, kind:'ex'|'tm', title, day, start, len, courts:[0始まり], home, away, note, hs, as }]
// home/away は { id: チームID } か { name: 名前 }。試合の表（matches）には入れないので、順位・トーナメント・時間の調整には影響しない
const eventsOf = (settings, cid) => ((settings.events || {})[cid] || []);
route('POST', '/api/admin/categories/:cid/events', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  if (user.role === 'scorer') fail(403, 'エキシビジョン・トレーニングマッチの登録は、大会の管理者・大会運営者が行います');
  const b = await body(req);
  const cfg = normalizeConfig(typeof c.config === 'string' ? JSON.parse(c.config) : c.config);
  const settings = readSettings(t);
  let list = [...eventsOf(settings, c.id)];
  if (b.action === 'delete') {
    if (!list.some((x) => x.id === b.id)) fail(404, '見つかりません');
    list = list.filter((x) => x.id !== b.id);
  } else {
    const e = b.ev || {};
    const kind = e.kind === 'tm' ? 'tm' : 'ex';
    const day = Math.max(0, Math.min(Number(e.day) || 0, Math.max(cfg.dayCount || 1, (cfg.dayBreakSlots || []).length + 1) - 1));
    const start = Math.round(Number(e.start));
    const len = Math.round(Number(e.len));
    if (!(start >= 0 && start < 24 * 60)) fail(400, '開始の時刻を入れてください');
    if (!(len >= 5 && len <= 600)) fail(400, '長さは5〜600分で入れてください');
    const courts = [...new Set((Array.isArray(e.courts) ? e.courts : []).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < cfg.courts))].sort((a, b2) => a - b2);
    if (!courts.length) fail(400, 'コートを選んでください');
    if (kind === 'tm' && courts.length !== 1) fail(400, 'トレーニングマッチのコートは1つ選んでください');
    const { teams, matches } = await loadCategoryData(db, c.id);
    const ids = new Set(teams.map((x) => x.id));
    const side = (v) => {
      if (v && v.id && ids.has(v.id)) return { id: v.id };
      const name = String((v && v.name) || '').trim().slice(0, 40);
      return name ? { name } : null;
    };
    const ev = {
      id: e.id && list.some((x) => x.id === e.id) ? e.id : uid(), kind, day, start, len, courts,
      title: clip(e.title, 40) || (kind === 'tm' ? 'トレーニングマッチ' : 'エキシビジョン'),
      note: clip(e.note, 200) || '',
    };
    if (kind === 'ex') {
      // 全体（全コートを止める休憩）／1コートだけ。終わった後の空き時間（分）
      ev.scope = e.scope === 'court' ? 'court' : 'all';
      if (ev.scope === 'court') ev.courts = courts.slice(0, 1);
      ev.gap = Math.max(0, Math.min(120, Math.round(Number(e.gap) || 0)));
    }
    if (kind === 'tm') {
      ev.home = side(e.home); ev.away = side(e.away);
      if (!ev.home || !ev.away) fail(400, '2つのチームを選んでください');
      if (ev.home.id && ev.home.id === ev.away.id) fail(400, '同じチームどうしは登録できません');
      const sc = (v) => (v === '' || v == null ? null : Math.max(0, Math.min(99, Math.round(Number(v)) || 0)));
      ev.hs = sc(e.hs); ev.as = sc(e.as);
      // 空いているコートか（その時間に、そのコートで試合・ほかの枠が入っていない）
      const end = start + len;
      const busy = matches.find((m) => m.court === courts[0] && dayOf(cfg, m.slot) === day && m.start_min < end && m.start_min + matchLengthFor(cfg, m) > start);
      if (busy) fail(409, `その時間の${courtName(cfg, courts[0])}には試合（${hhmm(busy.start_min)}〜）が入っています。空いているコートか時刻を選んでください`);
      const clash = list.find((x) => x.id !== ev.id && x.day === day && (x.scope === 'all' || x.courts.includes(courts[0])) && x.start < end && x.start + x.len > start);
      if (clash) fail(409, `その時間の${courtName(cfg, courts[0])}には「${clash.title}」が入っています`);
    }
    if (list.filter((x) => x.id !== ev.id).length >= 60) fail(400, '登録できるのは60件までです');
    list = [...list.filter((x) => x.id !== ev.id), ev].sort((a, b2) => a.day - b2.day || a.start - b2.start);
  }
  await db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...settings, events: { ...(settings.events || {}), [c.id]: list } }), t.id).run();
  await bump(db, t.id);
  return json({ ok: true, events: list });
}, 'admin');

// TMの試合の相手を登録する（name が空なら「相手は当日調整」に戻す）。結果・順位は変えない
route('POST', '/api/admin/matches/:id/tm-opponent', async ({ req, db, params, user }) => {
  const { m, c, t } = await getMatchCtx(db, params.id, user);
  if (user.role === 'scorer') fail(403, 'TMの相手の登録は大会の管理者・大会運営者が行います');
  const b = await body(req);
  const settings = readSettings(t);
  const tm = tmOf(settings, c.id);
  // 予選の不戦勝の試合、または棄権チームが入る（入る予定の）トーナメントの試合
  const ok = (m.forfeit && tm.includes(m.forfeit === 'home' ? m.away_team_id : m.home_team_id)) || (m.stage === 'knockout' && tm.length && (m.status !== 'confirmed' || m.forfeit));
  if (!ok) fail(400, 'トレーニングマッチの試合ではありません');
  const name = String(b.name || '').trim().slice(0, 60);
  const opp = { ...(settings.tmOpp || {}) };
  if (name) opp[m.id] = name; else delete opp[m.id];
  await db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...settings, tmOpp: opp }), t.id).run();
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// ---------- 日程の手直しの共通部品 ----------
// 予選リーグの節の番号を、組ごとに時刻の順で振り直す（1節の試合数 = 組のチーム数 ÷ 2、端数切り捨て）
function renumberLeague(matches, teams) {
  const size = {};
  for (const x of teams) if (x.group_label) size[x.group_label] = (size[x.group_label] || 0) + 1;
  const groups = [...new Set(matches.filter((m) => m.stage === 'league').map((m) => m.group_label))];
  for (const g of groups) {
    const per = Math.max(1, Math.floor((size[g] || 2) / 2));
    matches.filter((m) => m.stage === 'league' && m.group_label === g).sort((a, b) => a.slot - b.slot || a.court - b.court)
      .forEach((m, i) => { m.round = Math.floor(i / per) + 1; m.label = `${g}組 第${m.round}節`; });
  }
}
const snapshotMatches = (matches) => new Map(matches.map((m) => [m.id, { slot: m.slot, court: m.court, start_min: m.start_min, session: m.session, time_changed: m.time_changed, round: m.round, label: m.label }]));
// 変わった試合だけを保存し、変更前を履歴に残す（「1つ前に戻す」用）。変わった試合の数を返す
async function saveMatchChanges(db, c, label, before, matches) {
  const keys = ['slot', 'court', 'start_min', 'session', 'round', 'label'];
  const changed = matches.filter((m) => { const o = before.get(m.id); return o && keys.some((k) => o[k] !== m[k]); });
  if (!changed.length) return 0;
  const snap = { matches: changed.map((m) => ({ id: m.id, ...before.get(m.id) })), dayBreakSlots: c.config.dayBreakSlots || [], config: null };
  const stmts = [db.prepare('INSERT INTO time_history (id, category_id, label, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), c.id, label, JSON.stringify(snap), now())];
  for (const m of changed) stmts.push(db.prepare('UPDATE matches SET slot = ?, court = ?, start_min = ?, session = ?, round = ?, label = ? WHERE id = ?').bind(m.slot, m.court, m.start_min, m.session, m.round, m.label, m.id));
  await batchAll(db, stmts);
  await db.prepare('DELETE FROM time_history WHERE category_id = ? AND id NOT IN (SELECT id FROM time_history WHERE category_id = ? ORDER BY created_at DESC LIMIT 20)').bind(c.id, c.id).run();
  return changed.length;
}

// 当日の遅延調整（コート単位）
route('POST', '/api/admin/categories/:cid/delay', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  if (t.status !== 'live') fail(409, '遅延調整は「開催中」の大会で使えます。準備中は開始時刻の設定から全体を調整してください');
  const b = await body(req);
  const minutes = Math.trunc(Number(b.minutes));
  if (!minutes || Math.abs(minutes) > 240) fail(400, 'ずらす時間を分で入力してください（-240〜240）');
  const { teams, matches } = await loadCategoryData(db, c.id);
  const target = matches.find((x) => x.id === b.matchId);
  if (!target) fail(404, '試合が見つかりません');
  if (target.status !== 'none') fail(409, '結果が登録された試合は動かせません');
  const names = Object.fromEntries(teams.map((x) => [x.id, x.name]));
  const plan = planDelay(c.config, matches, target, minutes, b.lunchMode, (id) => names[id] || '未定');
  if (plan.needsLunchChoice || b.dryRun) return json(plan);
  await batchAll(db, plan.changes.map((ch) => db.prepare('UPDATE matches SET start_min = ?, time_changed = 1 WHERE id = ?').bind(ch.start_min, ch.id)));
  await bump(db, t.id);
  return json({ ok: true, changed: plan.changes.length, warnings: plan.warnings });
}, 'admin');

// ---------- 管理者: 時間の調整（雨天・遅れ・試合時間の変更など、当日のイレギュラー） ----------
// 結果が入った試合は動かさない。反映の前に変更内容と警告を確認でき、反映ごとに変更前の状態を保存して元に戻せる

const intIn = (v, lo, hi) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

function planRetime(cfg, matches, b) {
  const breaks = (cfg.dayBreakSlots || []).slice();
  const dayCount = Math.max(1, cfg.dayCount || 1);
  if (b.op === 'toend') return planToEnd(cfg, matches, b, breaks, dayCount);
  // 選んだ試合だけをずらす（ほかの試合の時刻は変えない）
  if (b.op === 'picked') {
    const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 500));
    const minutes = intIn(b.minutes, -600, 600);
    if (!minutes) fail(400, 'ずらす時間を分で入力してください（-600〜600）');
    const targets = matches.filter((m) => ids.has(m.id) && m.status === 'none');
    if (!targets.length) fail(409, '対象の試合がありません（結果が入った試合は動かせません）');
    for (const m of targets) {
      if (m.start_min + minutes < 0 || m.start_min + minutes > 1439) fail(400, '0:00〜23:59の範囲を超えてしまいます。ずらす時間を見直してください');
      m.start_min += minutes;
    }
    return { label: `選んだ${targets.length}試合を${minutes > 0 ? `${minutes}分遅らせる` : `${-minutes}分早める`}`, newBreaks: breaks, cfgPatch: null };
  }
  const day = intIn(b.day, 0, dayCount - 1);
  if (day == null) fail(400, '日を選んでください');
  const from = intIn(b.from, 0, 1440);
  if (from == null) fail(400, '対象の開始時刻を選んでください');
  const dcfg = { ...cfg, dayBreakSlots: breaks };
  const targets = matches.filter((m) => dayOf(dcfg, m.slot) === day && m.start_min >= from && m.status === 'none');
  if (!targets.length) fail(409, '対象の試合がありません（結果が入った試合は動かせません）');
  const dl = dayCount > 1 ? `${day + 1}日目 ` : '';
  let newBreaks = breaks;
  let cfgPatch = null;
  let label = '';
  if (b.op === 'shift') {
    const minutes = intIn(b.minutes, -600, 600);
    if (!minutes) fail(400, 'ずらす時間を分で入力してください（-600〜600）');
    for (const m of targets) m.start_min += minutes;
    label = `${dl}${hhmm(from)}以降の試合を${minutes > 0 ? `${minutes}分遅らせる` : `${-minutes}分早める`}（全コート）`;
  } else if (b.op === 'repack') {
    const periods = [1, 2, 3].includes(Number(b.periods)) ? Number(b.periods) : 2;
    const half = intIn(b.halfMinutes, 1, 60);
    const ht = periods > 1 ? intIn(b.halftimeMinutes, 0, 30) : 0;
    const iv = intIn(b.intervalMinutes, 0, 120);
    const start = intIn(b.start, 0, 1439);
    if (half == null || ht == null || iv == null || start == null) fail(400, '試合時間・試合間隔・開始時刻を正しく入力してください');
    const len = periods * half + (periods - 1) * ht;
    const slots = [...new Set(targets.map((m) => m.slot))].sort((x, y) => x - y);
    for (const m of targets) m.start_min = start + slots.indexOf(m.slot) * (len + iv);
    const lenText = periods === 1 ? `${half}分` : periods === 3 ? `${half}分×3` : `${half}分ハーフ`;
    label = `${dl}${hhmm(from)}以降の試合を${lenText}・間隔${iv}分で組み直し（${hhmm(start)}開始）`;
    if (b.saveConfig) {
      const timing = { periods, halfMinutes: half, halftimeMinutes: periods > 1 ? ht : cfg.halftimeMinutes };
      const koOnly = targets.every((m) => m.stage === 'knockout');
      cfgPatch = koOnly && cfg.koTiming && cfg.koTiming.enabled ? { koTiming: { ...cfg.koTiming, ...timing } } : { ...timing, intervalMinutes: iv };
    }
  } else if (b.op === 'moveday') {
    if (day >= dayCount - 1 || breaks[day] == null) fail(400, '最終日の試合は翌日に移せません');
    const B = breaks[day];
    if (matches.some((m) => dayOf(dcfg, m.slot) === day + 1 && m.status !== 'none')) fail(409, '翌日の試合にすでに結果が入っているため、移せません');
    const S = [...new Set(targets.map((m) => m.slot))].sort((x, y) => x - y);
    const k = S.length;
    const moved = new Set(targets);
    for (const m of matches) if (!moved.has(m) && m.slot >= B) m.slot += k;
    for (const m of targets) m.slot = B + S.indexOf(m.slot);
    newBreaks = breaks.map((x, i) => (i > day ? x + k : x));
    const ncfg = { ...cfg, dayBreakSlots: newBreaks };
    const list = matches.filter((m) => dayOf(ncfg, m.slot) === day + 1);
    const end = newBreaks[day + 1] != null ? newBreaks[day + 1] : Math.max(...matches.map((m) => m.slot)) + 1;
    const times = slotTimes(dayConfig(ncfg, day + 1), end - B, lenOfSlots(ncfg, list, B), gapOfSlots(ncfg, list, B));
    for (const m of list) { const x = times[m.slot - B]; if (x) { m.start_min = x.start; m.session = x.session; } }
    label = `${dl}${hhmm(from)}以降の試合（${targets.length}試合）を${day + 2}日目の最初に移す`;
  } else fail(400, '調整の種類を選んでください');
  if (matches.some((m) => m.start_min < 0 || m.start_min > 24 * 60)) fail(400, '時刻が0:00〜24:00の範囲を超えます');
  return { label, newBreaks, cfgPatch, day };
}

// 流れた試合を、そのコートのその日の最後に回す。ほかの試合の時刻はそのまま。
// コートの最後の行に空きが無ければ、その日の最後に1行足す（翌日以降の行は1つずつ後ろへ）
function planToEnd(cfg, matches, b, breaks, dayCount) {
  const target = matches.find((m) => m.id === b.matchId);
  if (!target) fail(404, '試合が見つかりません');
  if (target.status !== 'none') fail(409, '結果が登録された試合は動かせません');
  const day = dayOf(cfg, target.slot);

  const onDay = matches.filter((m) => dayOf(cfg, m.slot) === day);
  const lastRow = Math.max(...onDay.map((m) => m.slot));
  const others = onDay.filter((m) => m.court === target.court && m.id !== target.id);
  if (!others.length || Math.max(...others.map((m) => m.slot)) < target.slot) fail(409, 'この試合は、すでにこのコートの最後の試合です');
  const last = others.reduce((a, x) => (x.slot > a.slot || (x.slot === a.slot && x.start_min > a.start_min) ? x : a));
  const dcfg = dayConfig(cfg, day);
  const lastEnd = last.start_min + matchLengthFor(cfg, last) + (dcfg.intervalMinutes || 0);
  const oldStart = target.start_min;
  let newBreaks = breaks;
  let row;
  if (last.slot < lastRow) {
    row = last.slot + 1; // コートの最後の試合のすぐ下の行が空いている
  } else {
    row = lastRow + 1; // 1行足す
    for (const m of matches) if (m !== target && m.slot >= row) m.slot += 1;
    newBreaks = breaks.map((x, i) => (i >= day ? x + 1 : x));
  }
  const rowMates = matches.filter((m) => m !== target && m.slot === row);
  const rowStart = rowMates.length ? Math.min(...rowMates.map((m) => m.start_min)) : lastEnd;
  target.slot = row;
  target.start_min = Math.max(rowStart, lastEnd);
  target.session = last.session;
  const dl = dayCount > 1 ? `${day + 1}日目 ` : '';
  return { label: `${dl}${courtName(cfg, target.court)}の${hhmm(oldStart)}の試合（${target.label}）をコートの最後（${hhmm(target.start_min)}）に回す`, newBreaks, cfgPatch: null, day };
}

route('POST', '/api/admin/categories/:cid/retime', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  const b = await body(req);
  const { teams, matches } = await loadCategoryData(db, c.id);
  const before = new Map(matches.map((m) => [m.id, { slot: m.slot, start_min: m.start_min, session: m.session, time_changed: m.time_changed }]));
  const { label, newBreaks, cfgPatch } = planRetime(c.config, matches, b);
  const ncfg = { ...c.config, dayBreakSlots: newBreaks, ...(cfgPatch || {}) };
  const names = Object.fromEntries(teams.map((x) => [x.id, x.name]));
  const changed = matches.filter((m) => { const o = before.get(m.id); return o.slot !== m.slot || o.start_min !== m.start_min; });
  const warnings = scheduleWarnings(ncfg, matches, (id) => names[id] || '未定');
  const changes = changed.map((m) => {
    const o = before.get(m.id);
    return { id: m.id, label: m.label, court: m.court, home: names[m.home_team_id] || null, away: names[m.away_team_id] || null,
      beforeDay: dayOf(c.config, o.slot), before: o.start_min, afterDay: dayOf(ncfg, m.slot), after: m.start_min };
  }).sort((x, y) => x.afterDay - y.afterDay || x.after - y.after || x.court - y.court);
  if (b.dryRun) return json({ label, changes, warnings });
  if (!changed.length) fail(409, '変更される試合がありません');
  // 変更前の状態を保存（元に戻す用）
  const snap = {
    matches: changed.map((m) => ({ id: m.id, ...before.get(m.id) })),
    dayBreakSlots: c.config.dayBreakSlots || [],
    config: cfgPatch ? Object.fromEntries(Object.keys(cfgPatch).map((k) => [k, c.config[k]])) : null,
  };
  const stmts = [db.prepare('INSERT INTO time_history (id, category_id, label, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), c.id, label, JSON.stringify(snap), now())];
  for (const m of changed) stmts.push(db.prepare('UPDATE matches SET slot = ?, start_min = ?, session = ?, time_changed = 1 WHERE id = ?').bind(m.slot, m.start_min, m.session, m.id));
  if (cfgPatch || JSON.stringify(newBreaks) !== JSON.stringify(c.config.dayBreakSlots || [])) {
    stmts.push(db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify(normalizeConfig(ncfg)), c.id));
  }
  await batchAll(db, stmts);
  // 履歴は新しい20件まで
  await db.prepare('DELETE FROM time_history WHERE category_id = ? AND id NOT IN (SELECT id FROM time_history WHERE category_id = ? ORDER BY created_at DESC LIMIT 20)').bind(c.id, c.id).run();
  await bump(db, t.id);
  return json({ ok: true, label, changed: changed.length, warnings });
}, 'admin');

route('GET', '/api/admin/categories/:cid/retime/history', async ({ db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const r = await db.prepare('SELECT id, label, created_at FROM time_history WHERE category_id = ? ORDER BY created_at DESC LIMIT 5').bind(c.id).all();
  return json({ history: r.results });
}, 'admin');

// 直前の調整を元に戻す（時刻・日・設定を、調整の前の状態に。結果はそのまま）
route('POST', '/api/admin/categories/:cid/retime/undo', async ({ db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const t = await getTournament(db, c.tournament_id, user);
  const h = await db.prepare('SELECT * FROM time_history WHERE category_id = ? ORDER BY created_at DESC LIMIT 1').bind(c.id).first();
  if (!h) fail(404, '元に戻せる調整がありません');
  const snap = JSON.parse(h.data);
  const stmts = (snap.matches || []).map((m) => db.prepare('UPDATE matches SET slot = ?, start_min = ?, session = ?, time_changed = ?, court = COALESCE(?, court), round = COALESCE(?, round), label = COALESCE(?, label) WHERE id = ? AND category_id = ?')
    .bind(m.slot, m.start_min, m.session, m.time_changed || 0, m.court ?? null, m.round ?? null, m.label ?? null, m.id, c.id));
  for (const fid of snap.flips || []) stmts.push(db.prepare(FLIP_SQL).bind(fid, c.id));
  // 棄権の取り消し：その時点の結果に戻し、後から自動で不戦勝にした試合も未登録に戻す。棄権の記録から外す
  for (const r of snap.results || []) stmts.push(db.prepare('UPDATE matches SET home_score = ?, away_score = ?, home_pk = ?, away_pk = ?, forfeit = ?, status = ?, updated_by = ?, version = version + 1 WHERE id = ? AND category_id = ?')
    .bind(r.home_score ?? null, r.away_score ?? null, r.home_pk ?? null, r.away_pk ?? null, r.forfeit ?? null, r.status || 'none', r.updated_by ?? null, r.id, c.id));
  if (snap.withdraw) {
    const ids = new Set((snap.results || []).map((r) => r.id));
    const later = (await db.prepare('SELECT id FROM matches WHERE category_id = ? AND updated_by = ?').bind(c.id, snap.withdraw.by).all()).results.filter((r) => !ids.has(r.id));
    for (const r of later) stmts.push(db.prepare("UPDATE matches SET home_score = NULL, away_score = NULL, home_pk = NULL, away_pk = NULL, forfeit = NULL, status = 'none', updated_by = NULL, version = version + 1 WHERE id = ?").bind(r.id));
    const tt = await db.prepare('SELECT settings FROM tournaments WHERE id = ?').bind(t.id).first();
    const se = readSettings(tt);
    const next = { ...(se.withdrawn || {}), [c.id]: withdrawnOf(se, c.id).filter((x) => x !== snap.withdraw.teamId) };
    const tm = { ...(se.tm || {}), [c.id]: tmOf(se, c.id).filter((x) => x !== snap.withdraw.teamId) };
    stmts.push(db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...se, withdrawn: next, tm }), t.id));
  }
  const cfg = { ...c.config, dayBreakSlots: snap.dayBreakSlots || [], ...(snap.config || {}) };
  stmts.push(db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify(normalizeConfig(cfg)), c.id));
  stmts.push(db.prepare('DELETE FROM time_history WHERE id = ?').bind(h.id));
  await batchAll(db, stmts);
  if ((snap.flips || []).length || (snap.results || []).length || snap.withdraw) await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true, label: h.label });
}, 'admin');

// ---------- 管理者: 結果 ----------

// リーグ戦として扱う試合（予選リーグと、決勝の段のリーグ戦）。引き分けがあり、PK戦は無い
const isLeagueLike = (m) => m.stage === 'league' || /^R\d/.test(m.code || '');

function validateScore(m, b, cfg) {
  if (b.forfeit === 'home' || b.forfeit === 'away') {
    const [w, l] = cfg.forfeitScore || [3, 0];
    return { home: b.forfeit === 'home' ? w : l, away: b.forfeit === 'home' ? l : w, hpk: null, apk: null, forfeit: b.forfeit };
  }
  const home = intOrNull(b.home_score);
  const away = intOrNull(b.away_score);
  if (home == null || away == null) fail(400, '両チームの得点を入力してください');
  let hpk = intOrNull(b.home_pk);
  let apk = intOrNull(b.away_pk);
  if (isLeagueLike(m) || home !== away) { hpk = null; apk = null; }
  return { home, away, hpk, apk, forfeit: null };
}

function requirePkIfNeeded(m, s) {
  if (m.stage === 'knockout' && !isLeagueLike(m) && !s.forfeit && s.home === s.away && (s.hpk == null || s.apk == null || s.hpk === s.apk)) {
    fail(400, '同点のためPK戦の結果を入力してください（PKも同点では確定できません）');
  }
}

async function getMatchCtx(db, id, user) {
  const m = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(id).first();
  if (!m) fail(404, '試合が見つかりません');
  const c = await getCategory(db, m.category_id, user);
  const t = await getTournament(db, c.tournament_id, user);
  return { m: parseMatch(m), c, t };
}

route('POST', '/api/admin/matches/:id/result', async ({ req, db, params, user }) => {
  const { m, c, t } = await getMatchCtx(db, params.id, user);
  // スコア管理者は承認まで。確定済みの結果の書き換えは本部（管理者）だけ
  if (user.role === 'scorer' && m.status === 'confirmed') fail(403, '確定済みの結果は変更できません。修正が必要な場合は本部（管理者）に連絡してください');
  if (isStaffRole(user.role) && t.status === 'draft') fail(403, '準備中の大会の結果は登録できません');
  if (!m.home_team_id || !m.away_team_id) fail(409, '対戦チームが決まっていません');
  const b = await body(req);
  const s = validateScore(m, b, c.config);
  const confirm = !!b.confirm;
  if (confirm) requirePkIfNeeded(m, s);
  const status = confirm ? 'confirmed' : (m.status === 'confirmed' ? 'confirmed' : 'provisional');
  // 「結果訂正」の印は、確定済みの結果の得点（PK・不戦勝を含む）が実際に変わったときだけ付ける。
  // 同じ内容のもう一度の保存（確定ボタンの二度押しなど）では付けない
  const same = (a, b) => (a ?? null) === (b ?? null);
  const changed = !(same(m.home_score, s.home) && same(m.away_score, s.away) && same(m.home_pk, s.hpk) && same(m.away_pk, s.apk) && same(m.forfeit, s.forfeit));
  if (m.status === 'confirmed' && confirm && !changed) return json({ ok: true, unchanged: true });
  const corrected = m.status === 'confirmed' && changed ? 1 : m.corrected;
  await db.prepare(`UPDATE matches SET home_score = ?, away_score = ?, home_pk = ?, away_pk = ?, forfeit = ?, status = ?, corrected = ?,
    updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ?`)
    .bind(s.home, s.away, s.hpk, s.apk, s.forfeit, status, corrected, user.role === 'scorer' ? `スコア管理者（${user.name}）` : user.role === 'operator' ? `大会運営者（${user.name}）` : '本部', now(), m.id).run();
  await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true });
}, 'score');

route('POST', '/api/admin/categories/:cid/confirm', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const b = await body(req);
  const ids = Array.isArray(b.matchIds) ? b.matchIds : [];
  const { matches } = await loadCategoryData(db, c.id);
  const needsPk = (m) => m.stage === 'knockout' && !isLeagueLike(m) && !m.forfeit && m.home_score === m.away_score && (m.home_pk == null || m.away_pk == null || m.home_pk === m.away_pk);
  const picked = matches.filter((m) => ids.includes(m.id) && m.status === 'provisional');
  const targets = picked.filter((m) => !needsPk(m));
  const skipped = picked.length - targets.length;
  if (targets.length) {
    await batchAll(db, targets.map((m) => db.prepare("UPDATE matches SET status = 'confirmed', version = version + 1 WHERE id = ? AND status = 'provisional'").bind(m.id)));
    await syncKnockout(db, c);
    await bump(db, c.tournament_id);
  }
  return json({ ok: true, confirmed: targets.length, skipped });
}, 'score');

// 確定を取り消して仮登録に戻す
route('POST', '/api/admin/matches/:id/reopen', async ({ db, params, user }) => {
  const { m, c, t } = await getMatchCtx(db, params.id, user);
  if (m.status !== 'confirmed') fail(409, 'この試合は確定していません');
  await db.prepare("UPDATE matches SET status = 'provisional', corrected = 1, version = version + 1 WHERE id = ?").bind(m.id).run();
  await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

route('POST', '/api/admin/matches/:id/clear', async ({ db, params, user }) => {
  const { m, c, t } = await getMatchCtx(db, params.id, user);
  if (user.role === 'scorer' && m.status === 'confirmed') fail(403, '確定済みの結果は差し戻せません。修正が必要な場合は本部（管理者）に連絡してください');
  if (isStaffRole(user.role) && t.status === 'draft') fail(403, '準備中の大会の結果は変更できません');
  await db.prepare(`UPDATE matches SET home_score = NULL, away_score = NULL, home_pk = NULL, away_pk = NULL, forfeit = NULL,
    status = 'none', updated_by = NULL, updated_at = NULL, version = version + 1 WHERE id = ?`).bind(m.id).run();
  await syncKnockout(db, c);
  await bump(db, t.id);
  return json({ ok: true });
}, 'score');

route('POST', '/api/admin/categories/:cid/lottery', async ({ req, db, params, user }) => {
  const c = await getCategory(db, params.cid, user);
  const b = await body(req);
  const cfg = { ...c.config, lottery: { ...c.config.lottery, [b.group]: Array.isArray(b.order) ? b.order : [] } };
  await db.prepare('UPDATE categories SET config = ? WHERE id = ?').bind(JSON.stringify(cfg), c.id).run();
  await syncKnockout(db, { ...c, config: cfg });
  await bump(db, c.tournament_id);
  return json({ ok: true });
}, 'admin');

// ---------- 管理者: スポンサー ----------

route('POST', '/api/admin/tournaments/:id/sponsors', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const name = clip(b.name, 60);
  if (!name) fail(400, 'スポンサー名を入力してください');
  const count = await db.prepare('SELECT COUNT(*) AS n FROM sponsors WHERE tournament_id = ?').bind(t.id).first();
  if (count.n >= 30) fail(400, 'スポンサーは30件まで登録できます');
  await db.prepare('INSERT INTO sponsors (id, tournament_id, name, url, image, sort, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .bind(uid(), t.id, name, checkUrl(b.url), checkBanner(b.image), count.n, now(), now()).run();
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

route('PATCH', '/api/admin/sponsors/:sid', async ({ req, db, params, user }) => {
  const sp = await db.prepare('SELECT * FROM sponsors WHERE id = ?').bind(params.sid).first();
  if (!sp) fail(404, 'スポンサーが見つかりません');
  await getTournament(db, sp.tournament_id, user);
  const b = await body(req);
  await db.prepare('UPDATE sponsors SET name = ?, url = ?, image = ?, active = ?, updated_at = ? WHERE id = ?').bind(
    b.name !== undefined ? clip(b.name, 60) || sp.name : sp.name,
    b.url !== undefined ? checkUrl(b.url) : sp.url,
    b.image ? checkBanner(b.image) : sp.image,
    b.active !== undefined ? (b.active ? 1 : 0) : sp.active,
    now(), sp.id).run();
  await bump(db, sp.tournament_id);
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/sponsors/:sid', async ({ db, params, user }) => {
  const sp = await db.prepare('SELECT * FROM sponsors WHERE id = ?').bind(params.sid).first();
  if (!sp) fail(404, 'スポンサーが見つかりません');
  await getTournament(db, sp.tournament_id, user);
  await db.batch([
    db.prepare('DELETE FROM sponsor_clicks WHERE sponsor_id = ?').bind(sp.id),
    db.prepare('DELETE FROM sponsors WHERE id = ?').bind(sp.id),
  ]);
  await bump(db, sp.tournament_id);
  return json({ ok: true });
}, 'admin');

route('POST', '/api/admin/tournaments/:id/sponsors/order', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const ids = Array.isArray(b.ids) ? b.ids : [];
  await batchAll(db, ids.map((id, i) => db.prepare('UPDATE sponsors SET sort = ? WHERE id = ? AND tournament_id = ?').bind(i, id, t.id)));
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// 日ごとのクリック数
route('GET', '/api/admin/sponsors/:sid/clicks', async ({ db, params, user }) => {
  const sp = await db.prepare('SELECT tournament_id FROM sponsors WHERE id = ?').bind(params.sid).first();
  if (!sp) fail(404, 'スポンサーが見つかりません');
  await getTournament(db, sp.tournament_id, user);
  const r = await db.prepare('SELECT day, count FROM sponsor_clicks WHERE sponsor_id = ? ORDER BY day DESC LIMIT 60').bind(params.sid).all();
  return json({ days: r.results });
}, 'admin');

// 添付画像の持ち主（大会 or プリセット）を操作できるか
async function checkAssetOwner(db, owner, user) {
  if (String(owner).startsWith('preset:')) {
    const p = await db.prepare('SELECT owner_id FROM presets WHERE id = ?').bind(String(owner).slice(7)).first();
    if (!p) fail(404, 'プリセットが見つかりません');
    if (!canEditOwned(user, p.owner_id)) fail(403, 'このプリセットは変更できません');
  } else await getTournament(db, owner, user);
}

// ---------- 管理者: 添付画像（要項の施設案内など） ----------

route('POST', '/api/admin/assets', async ({ req, db, user }) => {
  const b = await body(req);
  const owner = String(b.owner || '');
  await checkAssetOwner(db, owner, user);
  const id = uid();
  await db.prepare('INSERT INTO assets (id, owner, image, created_at) VALUES (?, ?, ?, ?)').bind(id, owner, checkBanner(b.image), now()).run();
  return json({ id, url: `/img/a/${id}` });
}, 'admin');

route('DELETE', '/api/admin/assets/:aid', async ({ db, params, user }) => {
  const a = await db.prepare('SELECT owner FROM assets WHERE id = ?').bind(params.aid).first();
  if (!a) return json({ ok: true });
  await checkAssetOwner(db, a.owner, user);
  await db.prepare('DELETE FROM assets WHERE id = ?').bind(params.aid).run();
  return json({ ok: true });
}, 'admin');

// ---------- 管理者: 忘れ物 ----------

route('POST', '/api/admin/tournaments/:id/lost', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const note = clip(b.note, 400);
  if (!note) fail(400, '忘れ物の内容を入力してください');
  await db.prepare('INSERT INTO lost_items (id, tournament_id, image, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), t.id, b.image ? checkPhoto(b.image) : null, note, 'open', now(), now()).run();
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');

// ----- お知らせ（保護者・コーチの画面のいちばん上に出す。画像も付けられる） -----
route('POST', '/api/admin/tournaments/:id/notices', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const text = clip(b.text, 600);
  if (!text) fail(400, 'お知らせの内容を入力してください');
  const n = await db.prepare('SELECT COUNT(*) AS n, MAX(sort) AS mx FROM notices WHERE tournament_id = ?').bind(t.id).first();
  if (n.n >= 30) fail(400, 'お知らせは30件までです。使わないものを削除してください');
  await db.prepare('INSERT INTO notices (id, tournament_id, text, image, sort, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), t.id, text, b.image ? checkPhoto(b.image) : null, (n.mx || 0) + 1, 'on', now(), now()).run();
  await bump(db, t.id);
  return json({ ok: true });
}, 'admin');
route('PATCH', '/api/admin/notices/:nid', async ({ req, db, params, user }) => {
  const it = await db.prepare('SELECT * FROM notices WHERE id = ?').bind(params.nid).first();
  if (!it) fail(404, '見つかりません');
  await getTournament(db, it.tournament_id, user);
  const b = await body(req);
  await db.prepare('UPDATE notices SET text = ?, image = ?, status = ?, sort = ?, updated_at = ? WHERE id = ?').bind(
    b.text !== undefined ? clip(b.text, 600) || it.text : it.text,
    b.image === null ? null : b.image ? checkPhoto(b.image) : it.image,
    b.status === 'on' || b.status === 'off' ? b.status : it.status,
    Number.isInteger(b.sort) ? b.sort : it.sort, now(), it.id).run();
  await bump(db, it.tournament_id);
  return json({ ok: true });
}, 'admin');
route('DELETE', '/api/admin/notices/:nid', async ({ db, params, user }) => {
  const it = await db.prepare('SELECT tournament_id FROM notices WHERE id = ?').bind(params.nid).first();
  if (!it) fail(404, '見つかりません');
  await getTournament(db, it.tournament_id, user);
  await db.prepare('DELETE FROM notices WHERE id = ?').bind(params.nid).run();
  await bump(db, it.tournament_id);
  return json({ ok: true });
}, 'admin');

// ----- 使い方を聞く（ナレッジの検索＋Cloudflare Workers AI の無料枠） -----
// 検索で合うカードを選び、AIにはそのカードだけを渡して答えさせる（ナレッジにないことは「分かりません」）。
// AIは1日の回数に上限（HELP_DAILY、人ごとは HELP_PER_USER）。上限・エラーのときは検索の結果だけを返す
const HELP_MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/qwen/qwen3-30b-a3b-fp8', '@cf/meta/llama-3.1-8b-instruct-fp8'];
// AIに1回聞く（失敗したら例外。考える過程の文字は取り除く）
async function helpRun(AI, model, sys, q) {
  const out = await AI.run(model, { messages: [{ role: 'system', content: sys }, { role: 'user', content: model.includes('qwen3') ? `${q} /no_think` : q }], max_tokens: 800, temperature: 0.2 });
  return aiText(out).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*/g, '').trim();
}
const errText = (e) => String((e && (e.message || e)) || 'unknown').slice(0, 200);
const ROLE_JA = { super: '全体管理者', region: '大会の管理者', operator: '大会運営者', scorer: 'スコア管理者', viewer: '閲覧専用' };
function aiText(out) {
  if (!out) return '';
  if (typeof out === 'string') return out;
  const t = out.response ?? out.result?.response ?? out.choices?.[0]?.message?.content ?? out.output_text ?? '';
  return typeof t === 'string' ? t : '';
}
route('POST', '/api/help/ask', async ({ req, env, db, user }) => {
  const b = await body(req);
  const q = clip(b.q, 200);
  if (!q) fail(400, '質問を入力してください');
  const edition = isSales(env) ? 'sales' : 'infinity';
  const role = user.viewer ? 'viewer' : user.role;
  const cards = searchKB(q, { edition, role }).slice(0, 4);
  const day = new Date().toISOString().slice(0, 10);
  const daily = Number(env.HELP_DAILY || 200), per = Number(env.HELP_PER_USER || 30);
  let answer = '', ai = false, reason = '';
  const errs = [];
  // 手元の確認用：HELP_FAKE_AI=1 のときは、AIの代わりに決まった文を返す（本番では設定しない）
  const AI = env.AI || (env.HELP_FAKE_AI ? { run: async (m, inp) => ({ response: `（確認用の答え）${inp.messages[1].content.replace(' /no_think', '')}は、［${cards[0].t}］の手順で行います。\n1. 下の説明の手順のとおりに進めます。` }) } : null);
  if (!AI) reason = 'off';
  else if (!cards.length) reason = 'nocard';
  else {
    const all = await db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM help_usage WHERE day = ?').bind(day).first();
    const mine = await db.prepare('SELECT n FROM help_usage WHERE day = ? AND uid = ?').bind(day, user.id).first();
    if (all.n >= daily || (mine && mine.n >= per)) reason = 'limit';
    else {
      const sys = [
        'あなたは少年サッカー大会の運営アプリ「INFINEX」の使い方の案内係です。',
        '下の【ナレッジ】に書いてあることだけを使って、質問に日本語で答えてください。',
        '書いていないことは推測せず「その操作はこの案内では分かりません。」とだけ書いてください。',
        '答え方：最初に一文で結論。そのあと、どの画面のどのボタンかを、番号付きの短い手順で。専門用語は使わず、やさしい言葉で。全体で250字以内。',
        'ボタンやタブの名前は［ ］で囲んでください。マークダウンの見出し・太字は使わないでください。',
        `質問した人の権限：${ROLE_JA[role] || '大会の管理者'}。その人にできない操作なら、誰に頼めばよいかを書いてください。`,
        `使っているアプリ：${edition === 'sales' ? '販売版（cup.infinex.cloud）' : 'INFINITY版'}`,
      ].join('\n');
      const kb = cards.map(cardText).join('\n\n');
      for (const model of HELP_MODELS) {
        try {
          answer = await helpRun(AI, model, `${sys}\n\n【ナレッジ】\n${kb}`, q);
          if (answer) { ai = true; break; }
          errs.push(`${model.split('/').pop()}：答えが空`); reason = 'error';
        } catch (e) { console.error('help ai', model, errText(e)); errs.push(`${model.split('/').pop()}：${errText(e)}`); reason = 'error'; }
      }
      if (ai) {
        await db.prepare('INSERT INTO help_usage (day, uid, n) VALUES (?, ?, 1) ON CONFLICT(day, uid) DO UPDATE SET n = n + 1').bind(day, user.id).run();
        reason = '';
      }
    }
  }
  await db.prepare('INSERT INTO help_log (id, at, uid, q, cards, ai) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), now(), user.id, q, cards.map((c) => c.id).join(','), ai ? 1 : 0).run().catch(() => {});
  // うまくいかなかった理由は、全体管理者・大会の管理者にだけ見せる（原因を調べるため）
  const detail = !ai && errs.length && ['super', 'region'].includes(role) ? errs.join(' ／ ') : undefined;
  return json({ answer, ai, reason, detail, cards: cards.map((c) => ({ id: c.id, t: c.t, where: c.where || '', steps: c.steps || [], notes: c.notes || [] })) });
}, 'score');
// よく聞かれること（質問の入口に出す）
// AIの動作確認（全体管理者・大会の管理者）：それぞれのAIに短い質問をして、動いたかどうかと理由を返す
route('GET', '/api/help/diag', async ({ env, user }) => {
  if (!['super', 'region'].includes(user.role)) fail(403, '権限がありません');
  if (!env.AI) return json({ binding: false, models: [] });
  const models = [];
  for (const model of HELP_MODELS) {
    const t0 = Date.now();
    try { const a = await helpRun(env.AI, model, '日本語で短く答えてください。', 'こんにちは'); models.push({ model, ok: !!a, ms: Date.now() - t0, text: a.slice(0, 60) }); }
    catch (e) { models.push({ model, ok: false, ms: Date.now() - t0, error: errText(e) }); }
  }
  return json({ binding: true, models });
}, 'admin');
route('GET', '/api/help/suggest', async ({ env, user }) => {
  const edition = isSales(env) ? 'sales' : 'infinity';
  const role = user.role === 'operator' ? 'op' : user.role === 'scorer' ? 'scorer' : user.role === 'super' ? 'super' : 'admin';
  const pick = { admin: ['create', 'teams', 'schedule', 'publish', 'outline', 'pdf'], super: edition === 'sales' ? ['sales-admin', 'plans', 'roles'] : ['super-accounts', 'accounts', 'create', 'backup'], op: ['result', 'retime', 'withdraw', 'awards', 'line-text', 'sns'], scorer: ['result', 'refresh', 'fix-result'] }[role] || [];
  const list = pick.map((id) => KB.find((c) => c.id === id)).filter((c) => c && (c.ed === 'all' || c.ed === edition));
  return json({ suggest: list.map((c) => c.t), ai: !!env.AI, diag: ['super', 'region'].includes(user.role) && !user.viewer });
}, 'score');

// ----- 閉会の確認（チームごとの「確認済み」とメモ） -----
// ---------- 写真販売（MUGEN PHOTO）向けの書き出し ----------
// 大会・チーム・試合（日時・コート・対戦カード）を、写真販売サイトで読み込める形（JSON）で書き出す。
// 写真販売サイトはこのファイルから大会・チーム・試合をまとめて作り、撮影者は試合を選んで写真を登録できる。
// key は同じ大会を何度書き出しても変わらないので、日程の変更やトーナメントの勝ち上がりを読み込み直して反映できる
const photoDayDate = (cat, d, t) => {
  const picked = cat.config.dayDates || [];
  if (picked[d]) return picked[d];
  if (!d) return t.date || null;
  const x = (cat.config.extraDays || [])[d - 1];
  return (x && x.date) || null;
};
const refLabelOf = (ref, byCode) => {
  if (!ref) return null;
  if (ref.t === 'grp') return `${ref.g}組${ref.r}位`;
  if (ref.t === 'win' || ref.t === 'lose') {
    const m = byCode[ref.m];
    return `${m ? m.label : ref.m}の${ref.t === 'win' ? '勝者' : '敗者'}`;
  }
  return null;
};
route('GET', '/api/admin/tournaments/:id/photo-export', async ({ db, env, params, user }) => {
  if (isSales(env)) fail(404, 'この機能はありません');
  const t = await getTournamentForRead(db, params.id, user);
  const cats = await loadFull(db, t);
  const teams = [];
  const matches = [];
  const pad = (n) => String(n).padStart(2, '0');
  const at = (date, min) => `${date}T${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
  for (const c of cats) {
    for (const x of c.teams) teams.push({ key: x.id, name: x.name, short_name: x.short_name || null, category: c.name, group: x.group_label || null });
    const byCode = Object.fromEntries(c.matches.filter((m) => m.code).map((m) => [m.code, m]));
    for (const m of c.matches) {
      const date = photoDayDate(c, dayOf(c.config, m.slot), t);
      if (!date) continue; // 日付が決まっていない日の試合は書き出さない
      const len = matchLengthFor(c.config, m) || 20;
      matches.push({
        key: m.id, category: c.name, label: m.label || '試合', stage: m.stage, group: m.group_label || null,
        court: courtName(c.config, m.court),
        starts_at: at(date, m.start_min), ends_at: at(date, m.start_min + len),
        team_a: m.home_team_id || null, team_b: m.away_team_id || null,
        team_a_label: m.home_team_id ? null : refLabelOf(m.home_ref, byCode),
        team_b_label: m.away_team_id ? null : refLabelOf(m.away_ref, byCode),
      });
    }
  }
  matches.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.court.localeCompare(b.court));
  return json({
    format: 'mugen-photo.event', version: 1, source: 'INFINEX', exported_at: now(),
    event: { key: t.id, name: t.name, held_on: t.date || null, end_on: t.end_date || null, venue: t.venue || null },
    teams, matches,
  });
}, 'admin');

route('GET', '/api/admin/tournaments/:id/closing', async ({ db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const rows = (await db.prepare('SELECT team_id, done, memo, updated_by, updated_at FROM closing_checks WHERE tournament_id = ?').bind(t.id).all()).results;
  const fees = (await db.prepare('SELECT team_id, status FROM fees WHERE tournament_id = ?').bind(t.id).all()).results;
  const fs = await db.prepare('SELECT amount FROM fee_settings WHERE tournament_id = ?').bind(t.id).first();
  return json({ checks: Object.fromEntries(rows.map((r) => [r.team_id, { done: !!r.done, memo: r.memo || '', by: r.updated_by || '', at: r.updated_at }])),
    fees: Object.fromEntries(fees.map((f) => [f.team_id, f.status])), feeUsed: !!(fs && fs.amount != null) || fees.length > 0 });
}, 'admin');
route('PATCH', '/api/admin/tournaments/:id/closing/:teamId', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const tm = await db.prepare('SELECT tm.id FROM teams tm JOIN categories c ON c.id = tm.category_id WHERE tm.id = ? AND c.tournament_id = ?').bind(params.teamId, t.id).first();
  if (!tm) fail(404, 'チームが見つかりません');
  const b = await body(req);
  const cur = (await db.prepare('SELECT * FROM closing_checks WHERE tournament_id = ? AND team_id = ?').bind(t.id, tm.id).first()) || {};
  const done = b.done !== undefined ? (b.done ? 1 : 0) : cur.done || 0;
  const memo = b.memo !== undefined ? clip(b.memo, 200) || null : cur.memo || null;
  await db.prepare(`INSERT INTO closing_checks (tournament_id, team_id, done, memo, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tournament_id, team_id) DO UPDATE SET done = excluded.done, memo = excluded.memo, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .bind(t.id, tm.id, done, memo, user.name || '本部', now()).run();
  return json({ ok: true });
}, 'admin');

// ----- LINEの定型文（団体ごと。大会をまたいで使う） -----
// 大会運営者・スコア管理者は、発行した管理者の定型文を使う
const tplOwner = (user) => (user.demo ? 'demo' : isStaffRole(user.role) ? user.parent_id || 'root' : user.id);
route('GET', '/api/admin/msg-templates', async ({ db, user }) => {
  const rows = (await db.prepare('SELECT id, name, body, sort, updated_at FROM msg_templates WHERE owner_id = ? ORDER BY sort, created_at').bind(tplOwner(user)).all()).results;
  return json({ templates: rows });
}, 'admin');
route('POST', '/api/admin/msg-templates', async ({ req, db, user }) => {
  const b = await body(req);
  const name = clip(b.name, 40), text = clip(b.body, 2000);
  if (!name || !text) fail(400, '名前と本文を入力してください');
  const o = tplOwner(user);
  const n = await db.prepare('SELECT COUNT(*) AS n, MAX(sort) AS mx FROM msg_templates WHERE owner_id = ?').bind(o).first();
  if (n.n >= 50) fail(400, '定型文は50件までです');
  const id = uid();
  await db.prepare('INSERT INTO msg_templates (id, owner_id, name, body, sort, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, o, name, text, (n.mx || 0) + 1, now(), now()).run();
  return json({ ok: true, id });
}, 'admin');
route('PATCH', '/api/admin/msg-templates/:tid', async ({ req, db, params, user }) => {
  const it = await db.prepare('SELECT * FROM msg_templates WHERE id = ? AND owner_id = ?').bind(params.tid, tplOwner(user)).first();
  if (!it) fail(404, '見つかりません');
  const b = await body(req);
  await db.prepare('UPDATE msg_templates SET name = ?, body = ?, sort = ?, updated_at = ? WHERE id = ?')
    .bind(b.name !== undefined ? clip(b.name, 40) || it.name : it.name, b.body !== undefined ? clip(b.body, 2000) || it.body : it.body,
      Number.isInteger(b.sort) ? b.sort : it.sort, now(), it.id).run();
  return json({ ok: true });
}, 'admin');
route('DELETE', '/api/admin/msg-templates/:tid', async ({ db, params, user }) => {
  await db.prepare('DELETE FROM msg_templates WHERE id = ? AND owner_id = ?').bind(params.tid, tplOwner(user)).run();
  return json({ ok: true });
}, 'admin');

route('PATCH', '/api/admin/lost/:lid', async ({ req, db, params, user }) => {
  const it = await db.prepare('SELECT * FROM lost_items WHERE id = ?').bind(params.lid).first();
  if (!it) fail(404, '見つかりません');
  await getTournament(db, it.tournament_id, user);
  const b = await body(req);
  await db.prepare('UPDATE lost_items SET note = ?, image = ?, status = ?, updated_at = ? WHERE id = ?').bind(
    b.note !== undefined ? clip(b.note, 400) || it.note : it.note,
    b.image === null ? null : b.image ? checkPhoto(b.image) : it.image,
    b.status === 'returned' || b.status === 'open' ? b.status : it.status,
    now(), it.id).run();
  await bump(db, it.tournament_id);
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/lost/:lid', async ({ db, params, user }) => {
  const it = await db.prepare('SELECT tournament_id FROM lost_items WHERE id = ?').bind(params.lid).first();
  if (!it) fail(404, '見つかりません');
  await getTournament(db, it.tournament_id, user);
  await db.prepare('DELETE FROM lost_items WHERE id = ?').bind(params.lid).run();
  await bump(db, it.tournament_id);
  return json({ ok: true });
}, 'admin');

// ---------- 管理者: プリセット（要項など） ----------

route('GET', '/api/admin/presets', async ({ db, url, user }) => {
  const kind = url.searchParams.get('kind') || 'outline';
  const r = isSuper(user) ? await db.prepare('SELECT * FROM presets WHERE kind = ? ORDER BY updated_at DESC').bind(kind).all()
    : await db.prepare("SELECT * FROM presets WHERE kind = ? AND (owner_id = ? OR ((owner_id IS NULL OR owner_id = 'root') AND shared = 1)) ORDER BY updated_at DESC").bind(kind, user.id).all();
  return json({ presets: r.results.map((x) => ({ ...x, data: JSON.parse(x.data), common: sharedOwner(x.owner_id), published: !!x.shared, editable: canEditOwned(user, x.owner_id) })) });
}, 'admin');

route('POST', '/api/admin/presets', async ({ req, db, user }) => {
  const b = await body(req);
  const name = clip(b.name, 60);
  if (!name) fail(400, 'プリセット名を入力してください');
  const id = uid();
  // 添付画像はプリセット用にコピーしておく（元の大会を消しても残るように）
  const map = await copyAssets(db, outlineImageIds(b.data), `preset:${id}`);
  const data = remapOutline(b.data || {}, map);
  if (JSON.stringify(data).length > 300_000) fail(400, '内容が長すぎます');
  await db.prepare('INSERT INTO presets (id, kind, name, data, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, String(b.kind || 'outline'), name, JSON.stringify(data), ownerOf(user), now(), now()).run();
  return json({ ok: true, id });
}, 'admin');

route('PATCH', '/api/admin/presets/:pid', async ({ req, db, params, user }) => {
  const p = await db.prepare('SELECT * FROM presets WHERE id = ?').bind(params.pid).first();
  if (!p) fail(404, 'プリセットが見つかりません');
  if (!canEditOwned(user, p.owner_id)) fail(403, 'このプリセットは作成した管理者だけが変更できます');
  const b = await body(req);
  const data = b.data !== undefined ? JSON.stringify(b.data) : p.data;
  if (data.length > 300_000) fail(400, '内容が長すぎます');
  let shared = p.shared;
  if (b.shared !== undefined) { mustSuper(user); if (!sharedOwner(p.owner_id)) fail(400, '地域管理者のプリセットは公開できません'); shared = b.shared ? 1 : 0; }
  await db.prepare('UPDATE presets SET name = ?, data = ?, shared = ?, updated_at = ? WHERE id = ?').bind(b.name ? clip(b.name, 60) : p.name, data, shared, now(), p.id).run();
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/presets/:pid', async ({ db, params, user }) => {
  const p = await db.prepare('SELECT owner_id FROM presets WHERE id = ?').bind(params.pid).first();
  if (!p) fail(404, 'プリセットが見つかりません');
  if (!canEditOwned(user, p.owner_id)) fail(403, 'このプリセットは作成した管理者だけが削除できます');
  await db.batch([
    db.prepare('DELETE FROM assets WHERE owner = ?').bind(`preset:${params.pid}`),
    db.prepare('DELETE FROM presets WHERE id = ?').bind(params.pid),
  ]);
  return json({ ok: true });
}, 'admin');

// プリセットの要項を大会に読み込む（添付画像は大会用にコピー）
route('POST', '/api/admin/tournaments/:id/apply-preset', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const p = await db.prepare('SELECT * FROM presets WHERE id = ?').bind(b.presetId).first();
  if (!p || !(isSuper(user) || (sharedOwner(p.owner_id) && p.shared) || p.owner_id === user.id)) fail(404, 'プリセットが見つかりません');
  const data = JSON.parse(p.data);
  const map = await copyAssets(db, outlineImageIds(data), t.id);
  const settings = { ...readSettings(t), outline: remapOutline(data, map) };
  await db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify(settings), t.id).run();
  await bump(db, t.id);
  return json({ ok: true, outline: settings.outline });
}, 'admin');

// 形式テンプレートの名前変更・上書き
route('PATCH', '/api/admin/templates/:id', async ({ req, db, params, user }) => {
  const tp = await db.prepare('SELECT * FROM templates WHERE id = ?').bind(params.id).first();
  if (!tp) fail(404, 'テンプレートが見つかりません');
  if (!canEditOwned(user, tp.owner_id)) fail(403, 'このテンプレートは作成した管理者だけが変更できます');
  const b = await body(req);
  const cfg = b.config ? JSON.stringify(Object.fromEntries(TEMPLATE_KEYS.filter((k) => k in b.config).map((k) => [k, b.config[k]]))) : tp.config;
  let shared = tp.shared;
  if (b.shared !== undefined) { mustSuper(user); if (!sharedOwner(tp.owner_id)) fail(400, '地域管理者のテンプレートは公開できません'); shared = b.shared ? 1 : 0; }
  await db.prepare('UPDATE templates SET name = ?, config = ?, shared = ? WHERE id = ?').bind(b.name ? clip(b.name, 60) : tp.name, cfg, shared, tp.id).run();
  return json({ ok: true });
}, 'admin');

// 大会をコピーして新しい大会を作る（カテゴリの設定・要項・駐車券・スポンサー。チームは任意）
// 大会をコピーして新しい大会を作る
//  scope: settings（設定・要項・駐車券・スポンサー） / teams（＋チーム） / all（丸ごと：チーム・組分け・日程）
//  withResults: 丸ごとのとき、結果もコピーする
const MATCH_COLS = ['stage', 'group_label', 'round', 'code', 'label', 'slot', 'court', 'start_min', 'session', 'home_team_id', 'away_team_id', 'home_ref', 'away_ref',
  'place_w', 'place_l', 'home_score', 'away_score', 'home_pk', 'away_pk', 'forfeit', 'status', 'updated_by', 'updated_at', 'version', 'time_changed', 'corrected', 'ref_conflict'];
route('POST', '/api/admin/tournaments/:id/copy', async ({ req, env, db, params, user }) => {
  const b = await body(req);
  // 無料プラン：コピーして次の大会を作り、元の大会は削除する（replaceSource）
  const replace = !!b.replaceSource && !!planKey(env, user);
  const t = replace ? await getTournament(db, params.id, user) : await getTournamentForRead(db, params.id, user);
  await mustTournamentRoom(env, db, user, replace ? t.id : null);
  const scope = ['settings', 'teams', 'all'].includes(b.scope) ? b.scope : b.withTeams ? 'teams' : 'settings';
  const withTeams = scope !== 'settings';
  const withSchedule = scope === 'all';
  const withResults = withSchedule && !!b.withResults;
  const name = clip(b.name, 80) || `${t.name}（コピー）`;
  const cats = (await db.prepare('SELECT * FROM categories WHERE tournament_id = ? ORDER BY sort, created_at').bind(t.id).all()).results;
  if (planKey(env, user)) {
    if (cats.length > 1) fail(402, CAT_MSG, { code: 'plan_limit', what: 'categories' });
    if (scope !== 'settings') for (const c of cats) mustTeamRoom(env, user, 0, (await db.prepare('SELECT COUNT(*) AS n FROM teams WHERE category_id = ?').bind(c.id).first()).n);
  }
  // 日程ごとコピーするときは、元の日程の日数分の期間を確保する
  let end = b.end_date || null;
  if (withSchedule && b.date) {
    const need = Math.max(1, ...cats.map((c) => normalizeConfig(JSON.parse(c.config)).dayCount || 1));
    const last = addDays(b.date, need - 1);
    if (!end || end < last) end = last;
  }
  end = checkRange(b.date || null, end);
  const nid = uid();
  const settings = readSettings(t);
  const amap = await copyAssets(db, outlineImageIds(settings.outline), nid);
  if (settings.outline) settings.outline = remapOutline(settings.outline, amap);
  await db.prepare('INSERT INTO tournaments (id, slug, name, date, end_date, venue, logo, show_logo, pin, settings, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(nid, randomSlug(), name, b.date || null, end, t.venue, t.logo, t.show_logo, randomPin(), JSON.stringify(noPublic(settings)), user.id === 'root' ? null : user.id, now(), now()).run();
  const dates = tournamentDates({ date: b.date, end_date: end });
  const stmts = [];
  let teamCount = 0, matchCount = 0;
  for (const c of cats) {
    const cfg = normalizeConfig(JSON.parse(c.config));
    const days = Math.max(1, cfg.dayCount || 1);
    const tmap = {};
    const teams = withTeams ? (await db.prepare('SELECT * FROM teams WHERE category_id = ?').bind(c.id).all()).results : [];
    for (const x of teams) tmap[x.id] = uid();
    const mapIds = (arr) => (arr || []).map((id) => tmap[id]).filter(Boolean);
    const ncfg = {
      ...cfg,
      dayDates: dates.slice(0, days),
      dayBreakSlots: withSchedule ? cfg.dayBreakSlots || [] : [],
      lottery: withResults ? Object.fromEntries(Object.entries(cfg.lottery || {}).map(([g, ids]) => [g, mapIds(ids)])) : {},
      grouping: withTeams ? {
        fixed: Object.fromEntries(Object.entries((cfg.grouping || {}).fixed || {}).filter(([id]) => tmap[id]).map(([id, g]) => [tmap[id], g])),
        separate: ((cfg.grouping || {}).separate || []).map(mapIds).filter((x) => x.length > 1),
      } : { fixed: {}, separate: [] },
    };
    const cid = uid();
    stmts.push(db.prepare('INSERT INTO categories (id, tournament_id, name, sort, config, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(cid, nid, c.name, c.sort, JSON.stringify(normalizeConfig(ncfg)), now()));
    for (const x of teams) {
      stmts.push(db.prepare('INSERT INTO teams (id, category_id, name, short_name, club, logo, sort, group_label, prefecture, master_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(tmap[x.id], cid, x.name, x.short_name, x.club, x.logo, x.sort, withSchedule ? x.group_label : null, x.prefecture ?? null, x.master_id ?? null));
      teamCount++;
    }
    if (withSchedule) {
      const ms = (await db.prepare('SELECT * FROM matches WHERE category_id = ?').bind(c.id).all()).results;
      for (const m of ms) {
        const v = { ...m };
        v.home_team_id = m.home_team_id ? tmap[m.home_team_id] || null : null;
        v.away_team_id = m.away_team_id ? tmap[m.away_team_id] || null : null;
        if (!withResults) {
          Object.assign(v, { home_score: null, away_score: null, home_pk: null, away_pk: null, forfeit: null, status: 'none', updated_by: null, updated_at: null,
            version: 1, time_changed: 0, corrected: 0, ref_conflict: 0 });
          // トーナメントの「A組1位」などで決まる枠は、結果が無いので未定に戻す
          if (m.home_ref) v.home_team_id = null;
          if (m.away_ref) v.away_team_id = null;
        }
        stmts.push(db.prepare(`INSERT INTO matches (id, category_id, ${MATCH_COLS.join(', ')}) VALUES (?, ?, ${MATCH_COLS.map(() => '?').join(', ')})`)
          .bind(uid(), cid, ...MATCH_COLS.map((k) => (v[k] === undefined ? null : v[k]))));
        matchCount++;
      }
    }
  }
  const sps = (await db.prepare('SELECT * FROM sponsors WHERE tournament_id = ?').bind(t.id).all()).results;
  for (const sp of sps) stmts.push(db.prepare('INSERT INTO sponsors (id, tournament_id, name, url, image, sort, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), nid, sp.name, sp.url, sp.image, sp.sort, sp.active, now(), now()));
  await batchAll(db, stmts);
  if (replace) await deleteTournamentData(db, t); // 無料プラン：元の大会を削除（画面で確認済み）
  return json({ ok: true, id: nid, categories: cats.length, teams: teamCount, matches: matchCount, replaced: replace });
}, 'admin');

// ---------- 管理者: バックアップ（読み出しだけ。データは変更しない）と復元（新しい大会として追加） ----------

const BACKUP_FORMAT = 'infinex-backup';
const BACKUP_VERSION = 1;
const OMIT_TOURNAMENT = ['pin', 'pin_version', 'shared_with'];

// 1つの大会のデータをまとめる
async function tournamentBundle(db, t) {
  const settings = readSettings(t);
  const cats = (await db.prepare('SELECT * FROM categories WHERE tournament_id = ? ORDER BY sort, created_at').bind(t.id).all()).results;
  const teams = [], matches = [];
  for (const c of cats) {
    teams.push(...(await db.prepare('SELECT * FROM teams WHERE category_id = ?').bind(c.id).all()).results);
    matches.push(...(await db.prepare('SELECT * FROM matches WHERE category_id = ?').bind(c.id).all()).results);
  }
  const sponsors = (await db.prepare('SELECT * FROM sponsors WHERE tournament_id = ?').bind(t.id).all()).results;
  const lost = (await db.prepare('SELECT * FROM lost_items WHERE tournament_id = ?').bind(t.id).all()).results;
  const assets = [];
  for (const id of [...new Set(outlineImageIds(settings.outline))].filter(Boolean)) {
    const a = await db.prepare('SELECT id, image FROM assets WHERE id = ?').bind(id).first();
    if (a) assets.push(a);
  }
  const tour = { ...t };
  for (const k of OMIT_TOURNAMENT) delete tour[k];
  return { tournament: tour, categories: cats, teams, matches, sponsors, lost_items: lost, assets };
}

const backupFile = (extra) => ({ format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: now(), ...extra });

// この大会のバックアップ（大会の管理者・共有された地域管理者・閲覧専用）
route('GET', '/api/admin/tournaments/:id/backup', async ({ db, params, user }) => {
  const t = await getTournamentForRead(db, params.id, user);
  return json(backupFile({ kind: 'tournament', tournaments: [await tournamentBundle(db, t)] }));
}, 'admin');

// 全データのバックアップ（全体管理者のみ。アカウントはパスワードを含めない）
route('GET', '/api/admin/backup', async ({ db, user }) => {
  mustSuper(user);
  if (user.viewer) fail(403, '閲覧専用のアカウントでは、全データのバックアップは作成できません');
  const ts = (await db.prepare('SELECT * FROM tournaments ORDER BY date DESC, created_at DESC').all()).results;
  const tournaments = [];
  for (const t of ts) tournaments.push(await tournamentBundle(db, t));
  const templates = (await db.prepare('SELECT * FROM templates').all()).results;
  const presets = (await db.prepare('SELECT * FROM presets').all()).results;
  const presetAssets = (await db.prepare("SELECT id, owner, image FROM assets WHERE owner LIKE 'preset:%'").all()).results;
  const users = (await db.prepare('SELECT id, login_id, name, region, role, active, scope, parent_id, created_at FROM users').all()).results;
  return json(backupFile({ kind: 'all', tournaments, templates, presets, preset_assets: presetAssets, users }));
}, 'admin');

// 復元：バックアップの中の1つの大会を、新しい大会（準備中）として追加する。既存の大会は変更しない
route('POST', '/api/admin/restore', async ({ req, env, db, user }) => {
  const b = await body(req);
  const bundle = b && b.bundle;
  if (!bundle || typeof bundle !== 'object' || !bundle.tournament || !Array.isArray(bundle.categories)) fail(400, 'バックアップのファイルの形式が正しくありません');
  if (isSales(env) && isSuper(user)) fail(403, 'システム管理者は大会を作成しません（大会は各団体が作成します）');
  if (planKey(env, user)) {
    await mustTournamentRoom(env, db, user);
    if (bundle.categories.length > 1) fail(402, CAT_MSG, { code: 'plan_limit', what: 'categories' });
    const tAll = Array.isArray(bundle.teams) ? bundle.teams : [];
    for (const c of bundle.categories) mustTeamRoom(env, user, 0, Math.min(300, tAll.filter((x) => x && c && x.category_id === c.id).length));
  }
  return json({ ok: true, ...(await restoreBundle(db, bundle, user.id === 'root' ? null : user.id, b.name)) });
}, 'admin');

// ---------- デモ（販売用の紹介ページから誰でも触れる大会） ----------
const DEMO_LOGIN = 'demo-operator';
// デモの運営モードを終える：デモで開いていたら、デモの前のログイン（あれば）に戻す。デモでなければ null
async function leaveDemo(req, env, db) {
  const a = await readAdmin(req, env);
  if (!a || a.uid === 'root') return null;
  const u = await db.prepare('SELECT login_id FROM users WHERE id = ?').bind(a.uid).first();
  if (!u || u.login_id !== DEMO_LOGIN) return null;
  const prev = getCookie(req, 'admprev');
  return [cookie('admprev', '', 0), prev ? cookie('adm', prev, 30 * 86400) : cookie('adm', '', 0)];
}
const withCookies = (res, list) => {
  const r = new Response(res.body, res);
  for (const c of list) r.headers.append('Set-Cookie', c);
  r.headers.set('Cache-Control', 'no-store');
  return r;
};
const DEMO_MSG = 'デモのため、変更はできません。実際の操作は、無料プランでお試しください';
// デモ大会が無ければバックアップから作る。運営モード用のアカウント（パスワードは誰も知らない）も用意する
async function ensureDemo(env, db) {
  let t = await db.prepare(`SELECT id, slug FROM tournaments WHERE settings LIKE '%"demo":true%' ORDER BY created_at LIMIT 1`).first();
  if (!t) {
    const r = await restoreBundle(db, DEMO_BUNDLE.tournaments[0], null, 'INFINEXカップ（デモ）');
    const row = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(r.id).first();
    await db.prepare("UPDATE tournaments SET settings = ?, status = 'live', updated_at = ? WHERE id = ?").bind(JSON.stringify({ ...readSettings(row), demo: true }), now(), r.id).run();
    t = { id: r.id, slug: row.slug };
  }
  let u = await db.prepare('SELECT id, scope, session_ver FROM users WHERE login_id = ?').bind(DEMO_LOGIN).first();
  if (!u) {
    const hp = await hashPassword(b64url(crypto.getRandomValues(new Uint8Array(24))));
    const id = uid();
    await db.prepare(`INSERT INTO users (id, login_id, name, region, role, pass_hash, pass_salt, iterations, active, session_ver, parent_id, scope, created_at, updated_at)
      VALUES (?, ?, 'デモの本部', NULL, 'operator', ?, ?, ?, 1, 1, 'root', ?, ?, ?)`).bind(id, DEMO_LOGIN, hp.hash, hp.salt, hp.iterations, JSON.stringify([t.id]), now(), now()).run();
    u = { id, session_ver: 1 };
  } else if (u.scope !== JSON.stringify([t.id])) {
    await db.prepare('UPDATE users SET scope = ? WHERE id = ?').bind(JSON.stringify([t.id]), u.id).run();
  }
  return { id: t.id, slug: t.slug, opId: u.id, opVer: u.session_ver };
}

// バックアップの1大会分を、新しい大会として入れる（復元・デモ大会で使う）
async function restoreBundle(db, bundle, ownerId, nameIn) {
  const src = bundle.tournament;
  const txt = (v, n) => (v == null ? null : String(v).slice(0, n));
  const json1 = (v, fallback) => { try { return JSON.parse(v); } catch { return fallback; } };
  const nid = uid();
  // 要項の画像は新しいIDで追加し、要項の中の参照を付け替える
  const settings = json1(src.settings || '{}', {}) || {};
  const amap = {};
  for (const a of Array.isArray(bundle.assets) ? bundle.assets : []) {
    if (!a || typeof a.image !== 'string' || !/^data:image\//.test(a.image) || a.image.length > 3_000_000) continue;
    const id = uid();
    await db.prepare('INSERT INTO assets (id, owner, image, created_at) VALUES (?, ?, ?, ?)').bind(id, nid, a.image, now()).run();
    amap[a.id] = id;
  }
  if (settings.outline) settings.outline = remapOutline(settings.outline, amap);
  delete settings.shared;
  const name = clip(nameIn, 80) || `${txt(src.name, 70) || '大会'}（復元）`;
  const logo = (() => { try { return checkLogo(src.logo); } catch { return null; } })();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(src.date || '') ? src.date : null;
  const end = /^\d{4}-\d{2}-\d{2}$/.test(src.end_date || '') ? src.end_date : null;
  await db.prepare('INSERT INTO tournaments (id, slug, name, date, end_date, venue, logo, show_logo, pin, settings, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(nid, randomSlug(), name, date, end, txt(src.venue, 120), logo, src.show_logo ? 1 : 0, randomPin(), JSON.stringify(noPublic(settings)), ownerId, now(), now()).run();
  const stmts = [];
  let teamCount = 0, matchCount = 0;
  const teamsAll = Array.isArray(bundle.teams) ? bundle.teams : [];
  const matchesAll = Array.isArray(bundle.matches) ? bundle.matches : [];
  for (const c of bundle.categories.slice(0, 20)) {
    if (!c || !c.id) continue;
    const cid = uid();
    const teams = teamsAll.filter((x) => x && x.category_id === c.id).slice(0, 300);
    const tmap = Object.fromEntries(teams.map((x) => [x.id, uid()]));
    const mapIds = (arr) => (Array.isArray(arr) ? arr : []).map((id) => tmap[id]).filter(Boolean);
    const cfg = normalizeConfig(json1(c.config || '{}', {}) || {});
    const ncfg = {
      ...cfg,
      lottery: Object.fromEntries(Object.entries(cfg.lottery || {}).map(([g, ids]) => [g, mapIds(ids)])),
      grouping: {
        fixed: Object.fromEntries(Object.entries((cfg.grouping || {}).fixed || {}).filter(([id]) => tmap[id]).map(([id, g]) => [tmap[id], g])),
        separate: ((cfg.grouping || {}).separate || []).map(mapIds).filter((x) => x.length > 1),
      },
    };
    stmts.push(db.prepare('INSERT INTO categories (id, tournament_id, name, sort, config, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(cid, nid, txt(c.name, 40) || 'カテゴリ', Number(c.sort) || 0, JSON.stringify(normalizeConfig(ncfg)), now()));
    for (const x of teams) {
      const tl = (() => { try { return checkLogo(x.logo); } catch { return null; } })();
      stmts.push(db.prepare('INSERT INTO teams (id, category_id, name, short_name, club, logo, sort, group_label, prefecture, master_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(tmap[x.id], cid, txt(x.name, 80) || 'チーム', txt(x.short_name, 40), txt(x.club, 80), tl, Number(x.sort) || 0, txt(x.group_label, 4), txt(x.prefecture, 12), txt(x.master_id, 64)));
      teamCount++;
    }
    for (const m of matchesAll.filter((x) => x && x.category_id === c.id).slice(0, 2000)) {
      const v = { ...m };
      v.home_team_id = m.home_team_id ? tmap[m.home_team_id] || null : null;
      v.away_team_id = m.away_team_id ? tmap[m.away_team_id] || null : null;
      stmts.push(db.prepare(`INSERT INTO matches (id, category_id, ${MATCH_COLS.join(', ')}) VALUES (?, ?, ${MATCH_COLS.map(() => '?').join(', ')})`)
        .bind(uid(), cid, ...MATCH_COLS.map((k) => (v[k] === undefined ? null : v[k]))));
      matchCount++;
    }
  }
  for (const sp of (Array.isArray(bundle.sponsors) ? bundle.sponsors : []).slice(0, 30)) {
    if (!sp || typeof sp.image !== 'string' || !/^data:image\//.test(sp.image) || sp.image.length > 3_000_000) continue;
    stmts.push(db.prepare('INSERT INTO sponsors (id, tournament_id, name, url, image, sort, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(uid(), nid, txt(sp.name, 80) || '', /^https?:\/\//.test(sp.url || '') ? txt(sp.url, 500) : '', sp.image, Number(sp.sort) || 0, sp.active ? 1 : 0, now(), now()));
  }
  for (const li of (Array.isArray(bundle.lost_items) ? bundle.lost_items : []).slice(0, 100)) {
    if (!li || !li.note) continue;
    const img = typeof li.image === 'string' && /^data:image\//.test(li.image) && li.image.length < 3_000_000 ? li.image : null;
    stmts.push(db.prepare('INSERT INTO lost_items (id, tournament_id, image, note, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uid(), nid, img, txt(li.note, 500), li.status === 'returned' ? 'returned' : 'open', li.created_at || now(), now()));
  }
  await batchAll(db, stmts);
  return { id: nid, name, categories: bundle.categories.length, teams: teamCount, matches: matchCount };
}

// ---------- 管理者: テンプレート ----------

const TEMPLATE_KEYS = ['dayBreaks', 'koTiming', 'periods', 'halfMinutes', 'halftimeMinutes', 'intervalMinutes', 'lunchEnabled', 'lunchStart', 'lunchMinutes', 'minLunchMinutes',
  'startTime', 'courts', 'courtNames', 'format', 'groups', 'advance', 'rankMode', 'knockoutPlan', 'tiebreak', 'forfeitScore', 'showStandings', 'minRestSlots'];

route('GET', '/api/admin/templates', async ({ db, user }) => {
  const r = isSuper(user) ? await db.prepare('SELECT * FROM templates ORDER BY created_at DESC').all()
    : await db.prepare("SELECT * FROM templates WHERE (owner_id = ? OR ((owner_id IS NULL OR owner_id = 'root') AND shared = 1)) ORDER BY created_at DESC").bind(user.id).all();
  return json({ templates: r.results.map((x) => ({ ...x, config: JSON.parse(x.config), common: sharedOwner(x.owner_id), published: !!x.shared, editable: canEditOwned(user, x.owner_id) })) });
}, 'admin');

route('POST', '/api/admin/templates', async ({ req, db, user }) => {
  const b = await body(req);
  if (!b.name) fail(400, 'テンプレート名を入力してください');
  const cfg = Object.fromEntries(TEMPLATE_KEYS.filter((k) => b.config && k in b.config).map((k) => [k, b.config[k]]));
  await db.prepare('INSERT INTO templates (id, name, config, owner_id, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), clip(b.name, 60), JSON.stringify(cfg), ownerOf(user), now()).run();
  return json({ ok: true });
}, 'admin');

route('DELETE', '/api/admin/templates/:id', async ({ db, params, user }) => {
  const tp = await db.prepare('SELECT owner_id FROM templates WHERE id = ?').bind(params.id).first();
  if (!tp) fail(404, 'テンプレートが見つかりません');
  if (!canEditOwned(user, tp.owner_id)) fail(403, 'このテンプレートは作成した管理者だけが削除できます');
  await db.prepare('DELETE FROM templates WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
}, 'admin');

// ---------- 閲覧者 ----------

route('GET', '/api/public/:slug', async ({ db, params, url }) => {
  const head = await getTournamentHead(db, params.slug);
  if (head.status === 'draft') fail(404, 'この大会はまだ公開されていません');
  // 閲覧ページは「閲覧ページ向けの版」で更新を判定する（仮登録では変わらない）
  if (url.searchParams.get('rev') === String(head.pub_rev)) return json({ unchanged: true, rev: head.pub_rev });
  return cachedPayload(`public:${head.slug}:${head.pub_rev}`, url.origin, async () => {
    const t = await getTournamentBySlug(db, params.slug);
    return publicPayload(db, { ...t, rev: t.pub_rev }, 'public');
  });
});

// ---------- 一般公開（クラブのサイトに載せる結果）----------
// 大会の設定で「一般公開する」にした大会だけ。保護者用とは別のID（publicSlug）で公開する
const OPEN_LIST = { at: 0, body: null };
// コピー・復元した大会は一般公開しない（公開用のIDも引き継がない）
const noPublic = ({ publicListing, publicSlug, ...rest }) => rest;
const isPublicOn = (settings) => settings.publicListing === true && typeof settings.publicSlug === 'string' && modeOf(settings) !== 'simple';
route('GET', '/api/open/tournaments', async ({ db }) => {
  if (OPEN_LIST.body && Date.now() - OPEN_LIST.at < 60_000) return jsonText(OPEN_LIST.body, 'hit');
  const rows = (await db.prepare(`SELECT id, name, date, end_date, venue, status, logo, show_logo, settings FROM tournaments
    WHERE status != 'draft' AND json_extract(settings, '$.publicListing') = 1 AND IFNULL(json_extract(settings, '$.mode'), 'full') != 'simple' ORDER BY date DESC, created_at DESC`).all()).results;
  const ids = rows.map((r) => r.id);
  const cats = {};
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    for (const c of (await db.prepare(`SELECT tournament_id, name FROM categories WHERE tournament_id IN (${part.map(() => '?').join(',')}) ORDER BY sort, created_at`).bind(...part).all()).results) (cats[c.tournament_id] ||= []).push(c.name);
  }
  const list = rows.map((r) => ({ r, st: readSettings(r) })).filter(({ st }) => isPublicOn(st)).map(({ r, st }) => ({
    id: st.publicSlug, name: r.name, date: r.date, end_date: r.end_date || null, venue: r.venue, status: r.status,
    logo: r.show_logo ? logoUrl('t', r.id, r.logo) : null, categories: cats[r.id] || [] }));
  OPEN_LIST.body = JSON.stringify({ tournaments: list }); OPEN_LIST.at = Date.now();
  return jsonText(OPEN_LIST.body, 'miss');
});
route('GET', '/api/open/t/:pid', async ({ db, params, url }) => {
  if (!/^[a-z0-9]{8,40}$/.test(params.pid)) fail(404, '大会が見つかりません');
  const t = await db.prepare("SELECT * FROM tournaments WHERE json_extract(settings, '$.publicSlug') = ?").bind(params.pid).first();
  if (!t || t.status === 'draft' || !isPublicOn(readSettings(t))) fail(404, 'この大会は公開されていません');
  if (url.searchParams.get('rev') === String(t.pub_rev)) return json({ unchanged: true, rev: t.pub_rev });
  return cachedPayload(`open:${params.pid}:${t.pub_rev}`, url.origin, async () => publicPayload(db, { ...t, rev: t.pub_rev }, 'open'));
});

// ---------- 参加費・領収書 ----------
// 発行元は管理者ごと（全体管理者＝root、地域管理者＝そのユーザー）。大会ごとに発行元を選べる（全体管理者はすべて、地域管理者は自分の発行元）。
// 発行した領収書は、発行元・金額・宛名などをその時点の内容で保存し（あとから設定を変えても変わらない）、取消は記録を残したまま「取消」にする
const REG_NO = /^T\d{13}$/;
const FEE_STATUS = ['unpaid', 'paid', 'waived'];
const PAY_METHODS = ['cash', 'transfer', 'other'];
const DELIVERY = ['preprint', 'print', 'qr', 'line', 'none'];
const jstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const yen = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? n : null; };
const mustAdminRole = (user) => { if (user.role === 'operator' || user.role === 'scorer') fail(403, '参加費の金額の既定・発行元の設定は、大会の管理者が行います'); };
const issuerOwner = (user) => (isSuper(user) ? 'root' : user.id);

async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const publicIssuer = (r) => (r ? { id: r.id, owner_id: r.owner_id, name: r.name, title: r.title || '', rep: r.rep || '', address: r.address || '', tel: r.tel || '', reg_no: r.reg_no || '',
  seal: r.seal ? `/img/seal/${r.seal}` : null, stamp: r.stamp ? `/img/seal/${r.stamp}` : null, use_stamp: !!(r.use_stamp && r.stamp) } : null);

// 大会の発行元：参加費の設定で選んだもの → 大会を作った管理者のもの
async function issuerFor(db, t) {
  const fs = await db.prepare('SELECT issuer_id FROM fee_settings WHERE tournament_id = ?').bind(t.id).first();
  if (fs && fs.issuer_id) { const r = await db.prepare('SELECT * FROM issuers WHERE id = ?').bind(fs.issuer_id).first(); if (r) return r; }
  return db.prepare('SELECT * FROM issuers WHERE owner_id = ?').bind(t.owner_id || 'root').first();
}

route('GET', '/api/admin/issuer', async ({ db, user }) => {
  mustAdminRole(user);
  const r = await db.prepare('SELECT * FROM issuers WHERE owner_id = ?').bind(issuerOwner(user)).first();
  return json({ issuer: publicIssuer(r) });
}, 'admin');

route('PUT', '/api/admin/issuer', async ({ req, db, user }) => {
  mustAdminRole(user);
  const b = await body(req);
  const name = clip(b.name, 80);
  if (!name) fail(400, '発行元の名前（団体名）を入力してください');
  const reg = clip(b.reg_no, 20).normalize('NFKC').replace(/[\s-]/g, '').toUpperCase();
  if (reg && !REG_NO.test(reg)) fail(400, '登録番号は「T」と13桁の数字で入力してください（例：T1234567890123）');
  const cur = await db.prepare('SELECT * FROM issuers WHERE owner_id = ?').bind(issuerOwner(user)).first();
  let seal = cur ? cur.seal : null;
  const stmts = [];
  const img = async (v) => { const d = checkLogo(v); const k = (await sha256hex(d)).slice(0, 32); stmts.push(db.prepare('INSERT OR IGNORE INTO seals (hash, data) VALUES (?, ?)').bind(k, d)); return k; };
  if (b.seal === null) seal = null;
  else if (typeof b.seal === 'string' && b.seal.startsWith('data:')) seal = await img(b.seal);
  // ゴム印の画像（団体名・住所などが入ったもの）
  let stamp = cur ? cur.stamp || null : null;
  if (b.stamp === null) stamp = null;
  else if (typeof b.stamp === 'string' && b.stamp.startsWith('data:')) stamp = await img(b.stamp);
  const useStamp = b.use_stamp !== undefined ? (b.use_stamp && stamp ? 1 : 0) : (cur && cur.use_stamp && stamp ? 1 : 0);
  const vals = [name, clip(b.title, 30) || null, clip(b.rep, 40) || null, clip(b.address, 120) || null, clip(b.tel, 30) || null, reg || null, seal, stamp, useStamp, now()];
  if (cur) stmts.push(db.prepare('UPDATE issuers SET name = ?, title = ?, rep = ?, address = ?, tel = ?, reg_no = ?, seal = ?, stamp = ?, use_stamp = ?, updated_at = ? WHERE id = ?').bind(...vals, cur.id));
  else stmts.push(db.prepare('INSERT INTO issuers (name, title, rep, address, tel, reg_no, seal, stamp, use_stamp, updated_at, id, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...vals, uid(), issuerOwner(user)));
  await db.batch(stmts);
  return json({ ok: true });
}, 'admin');

// 選べる発行元（全体管理者はすべて、地域管理者は自分のもの）
route('GET', '/api/admin/issuers', async ({ db, user }) => {
  mustAdminRole(user);
  const r = isSuper(user) ? (await db.prepare('SELECT * FROM issuers ORDER BY name').all()).results
    : (await db.prepare('SELECT * FROM issuers WHERE owner_id = ?').bind(user.id).all()).results;
  return json({ issuers: r.map(publicIssuer) });
}, 'admin');

async function feeData(db, t) {
  const fs = await db.prepare('SELECT * FROM fee_settings WHERE tournament_id = ?').bind(t.id).first();
  const teams = (await db.prepare(`SELECT tm.id, tm.name, tm.group_label, c.id AS category_id, c.name AS category, c.sort FROM teams tm JOIN categories c ON c.id = tm.category_id
    WHERE c.tournament_id = ? ORDER BY c.sort, c.name, tm.group_label, tm.name`).bind(t.id).all()).results;
  const fees = Object.fromEntries((await db.prepare('SELECT * FROM fees WHERE tournament_id = ?').bind(t.id).all()).results.map((f) => [f.team_id, f]));
  const receipts = (await db.prepare('SELECT * FROM receipts WHERE tournament_id = ? ORDER BY created_at').bind(t.id).all()).results
    .map(({ issuer, ...r }) => ({ ...r, issuer: JSON.parse(issuer) }));
  const def = fs && fs.amount != null ? fs.amount : null;
  return {
    settings: { amount: def, purpose: (fs && fs.purpose) || '', issuer_id: (fs && fs.issuer_id) || null },
    issuer: publicIssuer(await issuerFor(db, t)),
    teams: teams.map((tm) => {
      const f = fees[tm.id] || {};
      const amount = f.status === 'waived' ? 0 : f.amount != null ? f.amount : def;
      return { team_id: tm.id, name: tm.name, group_label: tm.group_label, category_id: tm.category_id, category: tm.category,
        amount, custom: f.amount != null, note: f.note || '', status: f.status || 'unpaid', method: f.method || null, paid_at: f.paid_at || null, paid_by: f.paid_by || null };
    }),
    receipts,
  };
}

route('GET', '/api/admin/tournaments/:id/fees', async ({ db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  return json(await feeData(db, t));
}, 'admin');

route('PUT', '/api/admin/tournaments/:id/fees/settings', async ({ req, db, params, user }) => {
  mustAdminRole(user);
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const amount = b.amount === '' || b.amount == null ? null : yen(b.amount);
  if (b.amount !== '' && b.amount != null && amount == null) fail(400, '参加費は0〜10,000,000円の整数で入力してください');
  let issuerId = b.issuer_id || null;
  if (issuerId) {
    const r = await db.prepare('SELECT owner_id FROM issuers WHERE id = ?').bind(issuerId).first();
    if (!r || (!isSuper(user) && r.owner_id !== user.id)) fail(400, 'この発行元は選べません');
  }
  await db.prepare(`INSERT INTO fee_settings (tournament_id, amount, purpose, issuer_id, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tournament_id) DO UPDATE SET amount = excluded.amount, purpose = excluded.purpose, issuer_id = excluded.issuer_id, updated_at = excluded.updated_at`)
    .bind(t.id, amount, clip(b.purpose, 60) || null, issuerId, now()).run();
  return json({ ok: true });
}, 'admin');

// チームごとの参加費：金額（空欄＝大会の既定）・メモ・状態（未収／受領済み／免除）・支払方法
route('PATCH', '/api/admin/tournaments/:id/fees/:teamId', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const tm = await db.prepare('SELECT tm.id FROM teams tm JOIN categories c ON c.id = tm.category_id WHERE tm.id = ? AND c.tournament_id = ?').bind(params.teamId, t.id).first();
  if (!tm) fail(404, 'チームが見つかりません');
  const b = await body(req);
  const cur = (await db.prepare('SELECT * FROM fees WHERE tournament_id = ? AND team_id = ?').bind(t.id, tm.id).first()) || {};
  let amount = cur.amount ?? null;
  if (b.amount !== undefined) {
    amount = b.amount === '' || b.amount === null ? null : yen(b.amount);
    if (b.amount !== '' && b.amount !== null && amount == null) fail(400, '金額は0〜10,000,000円の整数で入力してください');
  }
  const status = b.status !== undefined ? b.status : cur.status || 'unpaid';
  if (!FEE_STATUS.includes(status)) fail(400, '状態が正しくありません');
  const method = b.method !== undefined ? (b.method || null) : cur.method || null;
  if (method && !PAY_METHODS.includes(method)) fail(400, '支払方法が正しくありません');
  const note = b.note !== undefined ? clip(b.note, 60) || null : cur.note || null;
  const paidAt = status === 'paid' ? (cur.status === 'paid' && cur.paid_at ? cur.paid_at : now()) : null;
  const paidBy = status === 'paid' ? (cur.status === 'paid' && cur.paid_by ? cur.paid_by : user.name || '本部') : null;
  await db.prepare(`INSERT INTO fees (tournament_id, team_id, amount, note, status, method, paid_at, paid_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tournament_id, team_id) DO UPDATE SET amount = excluded.amount, note = excluded.note, status = excluded.status, method = excluded.method,
    paid_at = excluded.paid_at, paid_by = excluded.paid_by, updated_at = excluded.updated_at`)
    .bind(t.id, tm.id, amount, note, status, method, paidAt, paidBy, now()).run();
  return json({ ok: true });
}, 'admin');

// 領収書の番号：発行元ごと・年ごとの通し番号（例：2026-0001）。取消しても番号は使い回さない
async function nextReceiptNo(db, issuerId, date) {
  const y = String(date).slice(0, 4);
  const r = await db.prepare('INSERT INTO receipt_counters (k, last) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET last = last + 1 RETURNING last').bind(`${issuerId}:${y}`).first();
  return `${y}-${String(r.last).padStart(4, '0')}`;
}

async function issueReceipt(db, t, issuer, team, fee, opts, user) {
  const amount = fee.amount;
  const purpose = opts.purpose;
  const snap = { name: issuer.name, title: issuer.title || '', rep: issuer.rep || '', address: issuer.address || '', tel: issuer.tel || '', reg_no: issuer.reg_no || '', seal: issuer.seal || null,
    stamp: issuer.use_stamp ? issuer.stamp : null,
    tournament: t.name, category: team.category };
  const tax = snap.reg_no ? Math.floor((amount * 10) / 110) : null; // 内税10%（1枚ごとに1回、切り捨て）
  const id = uid();
  const no = await nextReceiptNo(db, issuer.id, opts.issued_on);
  const r = { id, token: randomSlug(24), tournament_id: t.id, team_id: team.team_id, no, addressee: clip(opts.addressee || team.name, 60), amount, tax_amount: tax, purpose,
    issued_on: opts.issued_on, issuer: snap, delivery: opts.delivery, method: fee.status === 'paid' ? fee.method : null, status: 'valid', reissue_of: opts.reissue_of || null,
    created_by: user.name || '本部', created_at: now() };
  await db.prepare(`INSERT INTO receipts (id, token, tournament_id, team_id, no, addressee, amount, tax_amount, purpose, issued_on, issuer, delivery, method, status, reissue_of, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', ?, ?, ?)`)
    .bind(r.id, r.token, r.tournament_id, r.team_id, r.no, r.addressee, r.amount, r.tax_amount, r.purpose, r.issued_on, JSON.stringify(snap), r.delivery, r.method, r.reissue_of, r.created_by, r.created_at).run();
  return r;
}

const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? String(d) : null;

// 領収書の発行（まとめて／1チーム）。すでに有効な領収書があるチームは飛ばす（二重発行を防ぐ）
route('POST', '/api/admin/tournaments/:id/receipts', async ({ req, db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const ids = Array.isArray(b.team_ids) ? [...new Set(b.team_ids.map(String))].slice(0, 300) : [];
  if (!ids.length) fail(400, 'チームを選んでください');
  const delivery = DELIVERY.includes(b.delivery) ? b.delivery : 'print';
  const issued = validDate(b.issued_on) || jstToday();
  const data = await feeData(db, t);
  const issuerRow = await issuerFor(db, t);
  if (!issuerRow) fail(409, '領収書の発行元が未設定です。管理者が「発行元（領収書）」を登録してください');
  const issuer = { ...publicIssuer(issuerRow), seal: issuerRow.seal ? `/img/seal/${issuerRow.seal}` : null };
  const purpose = clip(b.purpose || data.settings.purpose || 'サッカー大会参加費として', 60);
  const out = [];
  const skipped = [];
  for (const tid of ids) {
    const team = data.teams.find((x) => x.team_id === tid);
    if (!team) continue;
    if (data.receipts.some((r) => r.team_id === tid && r.status === 'valid')) { skipped.push({ team_id: tid, reason: 'issued' }); continue; }
    if (!team.amount || team.status === 'waived') { skipped.push({ team_id: tid, reason: 'zero' }); continue; }
    out.push(await issueReceipt(db, t, issuer, team, team, { purpose, issued_on: issued, delivery, addressee: ids.length === 1 ? b.addressee : null }, user));
  }
  return json({ receipts: out, skipped });
}, 'admin');

// 取消（記録は残す）。再発行＝取り消して、今の金額・宛名で新しい番号の領収書を出す
route('POST', '/api/admin/receipts/:rid/void', async ({ req, db, params, user }) => {
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ?').bind(params.rid).first();
  if (!r) fail(404, '領収書が見つかりません');
  await getTournament(db, r.tournament_id, user);
  if (r.status !== 'valid') fail(409, 'この領収書はすでに取り消されています');
  const b = await body(req);
  const stmts = [db.prepare("UPDATE receipts SET status = 'void', void_reason = ?, voided_at = ?, voided_by = ? WHERE id = ?").bind(clip(b.reason, 80) || null, now(), user.name || '本部', r.id)];
  // 受け取りの記録も取り消す（未収に戻す）。ほかに有効な領収書があるときは戻さない
  if (b.unpaid) {
    const other = await db.prepare("SELECT 1 FROM receipts WHERE tournament_id = ? AND team_id = ? AND status = 'valid' AND id != ?").bind(r.tournament_id, r.team_id, r.id).first();
    if (!other) stmts.push(db.prepare("UPDATE fees SET status = 'unpaid', method = NULL, paid_at = NULL, paid_by = NULL, updated_at = ? WHERE tournament_id = ? AND team_id = ? AND status = 'paid'").bind(now(), r.tournament_id, r.team_id));
  }
  await db.batch(stmts);
  return json({ ok: true });
}, 'admin');

// 初期化（管理者だけ）：この大会の領収書と受け取りの記録を消す。チームごとの金額・メモ・免除と、参加費の設定は残す。
// 番号は使い回さない（次に発行する領収書は続きの番号になる）
route('POST', '/api/admin/tournaments/:id/fees/reset', async ({ db, params, user }) => {
  mustAdminRole(user);
  const t = await getTournament(db, params.id, user);
  const n = await db.prepare('SELECT COUNT(*) AS n FROM receipts WHERE tournament_id = ?').bind(t.id).first();
  await db.batch([
    db.prepare('DELETE FROM receipts WHERE tournament_id = ?').bind(t.id),
    db.prepare("UPDATE fees SET status = 'unpaid', method = NULL, paid_at = NULL, paid_by = NULL, updated_at = ? WHERE tournament_id = ? AND status = 'paid'").bind(now(), t.id),
  ]);
  return json({ ok: true, deleted: n ? n.n : 0 });
}, 'admin');

route('POST', '/api/admin/receipts/:rid/reissue', async ({ req, db, params, user }) => {
  const r = await db.prepare('SELECT * FROM receipts WHERE id = ?').bind(params.rid).first();
  if (!r) fail(404, '領収書が見つかりません');
  const t = await getTournament(db, r.tournament_id, user);
  const b = await body(req);
  const data = await feeData(db, t);
  const team = data.teams.find((x) => x.team_id === r.team_id);
  if (!team) fail(409, 'チームが見つかりません（削除された可能性があります）');
  if (!team.amount || team.status === 'waived') fail(409, '参加費が0円（免除）のため、再発行できません');
  const issuerRow = await issuerFor(db, t);
  if (!issuerRow) fail(409, '領収書の発行元が未設定です');
  if (r.status === 'valid') {
    await db.prepare("UPDATE receipts SET status = 'void', void_reason = ?, voided_at = ?, voided_by = ? WHERE id = ?").bind(`再発行のため（${clip(b.reason, 60) || '理由なし'}）`, now(), user.name || '本部', r.id).run();
  }
  const issuer = { ...publicIssuer(issuerRow), seal: issuerRow.seal ? `/img/seal/${issuerRow.seal}` : null };
  const nr = await issueReceipt(db, t, issuer, team, team, { purpose: clip(b.purpose || r.purpose, 60), issued_on: validDate(b.issued_on) || jstToday(), delivery: DELIVERY.includes(b.delivery) ? b.delivery : r.delivery,
    addressee: b.addressee || r.addressee, reissue_of: r.no }, user);
  return json({ receipt: nr });
}, 'admin');

// 受け取った人が見る領収書（QR・LINEのリンク）。番号を知っている人だけが開ける
// ---------- 紹介ページ（/lp/）の「使ってみたい」 ----------
const LP_SCENES = ['地域の大会', 'クラブ主催の大会', '協会・連盟', 'リーグ戦', 'その他'];
route('GET', '/api/lp/status', async ({ env, db }) => {
  const c = await db.prepare('SELECT COUNT(*) AS n FROM lp_interest').first();
  return json({ interest: c.n >= 10 ? c.n : null, open: isSales(env) && signupOpen(env) });
});
route('POST', '/api/lp/interest', async ({ req, db }) => {
  const b = await body(req);
  const scene = LP_SCENES.includes(b.scene) ? b.scene : null;
  // 同じ人からは1日1回だけ数える（名前・連絡先などは受け取らない）
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const rl = await rateLimit(db, `lp:${ip}`, 1, 86400);
  if (rl.ok) await db.prepare('INSERT INTO lp_interest (created_at, scene) VALUES (?, ?)').bind(now(), scene).run();
  return json({ ok: true });
});
route('GET', '/api/admin/lp-interest', async ({ db, user }) => {
  if (!isSuper(user)) fail(403, '全体管理者だけが見られます');
  const total = (await db.prepare('SELECT COUNT(*) AS n FROM lp_interest').first()).n;
  const week = (await db.prepare('SELECT COUNT(*) AS n FROM lp_interest WHERE created_at >= ?').bind(new Date(Date.now() - 7 * 86400000).toISOString()).first()).n;
  const scenes = (await db.prepare('SELECT scene, COUNT(*) AS n FROM lp_interest GROUP BY scene ORDER BY n DESC').all()).results;
  return json({ total, week, scenes });
}, 'admin');

route('GET', '/api/rcpt/:token', async ({ db, params }) => {
  if (!/^[a-z0-9]{24}$/.test(params.token)) fail(404, 'この領収書は見つかりません');
  const r = await db.prepare('SELECT * FROM receipts WHERE token = ?').bind(params.token).first();
  if (!r) fail(404, 'この領収書は見つかりません');
  const { issuer, token, created_by, voided_by, ...rest } = r;
  return json({ receipt: { ...rest, issuer: JSON.parse(issuer) } });
});

// ---------- 試合ごとの結果報告のリンク ----------
// 本部（管理者・大会運営者）が試合を選んで発行し、LINEで送る。リンクを開くとその1試合だけが表示され、点数を入れて送れる。
// 届いた結果は「仮登録」になり、本部が承認して初めて結果になる。確定・取り消し・大会の終了で使えなくなる
const REPORT_ID = /^[a-z0-9]{24}$/;

async function reportCtx(db, token) {
  if (!REPORT_ID.test(token)) fail(404, 'このリンクは使えません');
  const l = await db.prepare('SELECT * FROM report_links WHERE id = ?').bind(token).first();
  if (!l) fail(404, 'このリンクは使えません');
  const t = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(l.tournament_id).first();
  const mRow = await db.prepare('SELECT * FROM matches WHERE id = ?').bind(l.match_id).first();
  if (!t || !mRow) fail(410, 'この試合は見つかりません。本部に連絡してください');
  const m = parseMatch(mRow);
  const c = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(m.category_id).first();
  if (!c) fail(410, 'この試合は見つかりません。本部に連絡してください');
  c.config = normalizeConfig(JSON.parse(c.config));
  let closed = null;
  if (l.revoked) closed = 'このリンクは本部が取り消しました。';
  else if (t.status === 'finished') closed = '大会は終了しました。';
  else if (t.status === 'draft') closed = '大会はまだ公開されていません。';
  else if (m.status === 'confirmed') closed = 'この試合の結果は、本部で確定しました。';
  return { l, t, m, c, closed };
}

route('POST', '/api/admin/matches/:id/report-link', async ({ env, db, params, user, url }) => {
  const { m, t } = await getMatchCtx(db, params.id, user);
  if (t.status !== 'published' && t.status !== 'live') fail(409, '「公開中」か「開催中」の大会で発行できます');
  if (m.status === 'confirmed') fail(409, 'この試合は確定済みです');
  if (!m.home_team_id || !m.away_team_id) fail(409, '対戦チームが決まってから発行できます');
  // 同じ試合で使えるリンクがあれば、それをそのまま使う（何本も出回らないように）
  let l = await db.prepare('SELECT * FROM report_links WHERE match_id = ? AND revoked = 0 ORDER BY created_at DESC LIMIT 1').bind(m.id).first();
  if (!l) {
    const id = randomSlug(24);
    await db.prepare('INSERT INTO report_links (id, tournament_id, match_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, t.id, m.id, user.name || user.login_id || '本部', now()).run();
    l = { id, created_at: now(), used_at: null, used_count: 0, reporter: null };
  }
  // LINE（LIFF）の設定があれば、LINEの中で開くURL（名前とアイコンを一緒に送れる）にする
  return json({ id: l.id, url: env.LIFF_ID ? `https://liff.line.me/${env.LIFF_ID}/${l.id}` : `${url.origin}/rep/${l.id}`, created_at: l.created_at, used_at: l.used_at, used_count: l.used_count, reporter: l.reporter, line: !!l.line_name });
}, 'admin');

route('GET', '/api/admin/tournaments/:id/report-links', async ({ db, params, user }) => {
  const t = await getTournament(db, params.id, user);
  const r = await db.prepare('SELECT id, match_id, created_by, created_at, used_at, used_count, reporter FROM report_links WHERE tournament_id = ? AND revoked = 0 ORDER BY created_at DESC LIMIT 500').bind(t.id).all();
  return json({ links: r.results });
}, 'admin');

route('POST', '/api/admin/report-links/:rid/revoke', async ({ db, params, user }) => {
  const l = await db.prepare('SELECT * FROM report_links WHERE id = ?').bind(params.rid).first();
  if (!l) fail(404, 'リンクが見つかりません');
  await getTournament(db, l.tournament_id, user); // 操作できる大会か
  await db.prepare('UPDATE report_links SET revoked = 1 WHERE id = ?').bind(l.id).run();
  return json({ ok: true });
}, 'admin');

// リンクを開いた人に見せる内容（その1試合だけ）
// LINE（LIFF）から開いたときの入口で使う
route('GET', '/api/liff', async ({ env }) => json({ liffId: env.LIFF_ID || null }));

route('GET', '/api/report/:rid', async ({ env, db, params }) => {
  const { l, t, m, c, closed } = await reportCtx(db, params.rid);
  const name = async (id) => { const x = id ? await db.prepare('SELECT name, logo FROM teams WHERE id = ?').bind(id).first() : null; return x ? x.name : '未定'; };
  return json({
    tournament: { name: t.name }, category: c.name,
    match: { label: m.label, court: courtName(c.config, m.court), start: hhmm(m.start_min), day: (c.config.dayCount || 1) > 1 ? dayOf(c.config, m.slot) + 1 : null,
      home: await name(m.home_team_id), away: await name(m.away_team_id), pk: m.stage === 'knockout' && !isLeagueLike(m),
      status: m.status, sent: m.status === 'provisional' && l.used_at ? { home: m.home_score, away: m.away_score, home_pk: m.home_pk, away_pk: m.away_pk } : null },
    closed, reporter: l.reporter || '', liffId: env.LIFF_ID || null,
  });
});

// LINEのIDトークンを、LINEに問い合わせて確かめる（名前・アイコンを手で書き換えて送ってもはじかれる）
async function verifyLineToken(env, idToken) {
  if (!env.LIFF_ID || !idToken || String(idToken).length > 4000) return null;
  // 手元での確認用（本番では LINE_DEBUG を設定しない）："debug:<番号>:<名前>"
  if (env.LINE_DEBUG === '1' && String(idToken).startsWith('debug:')) { const [, sub, name] = String(idToken).split(':'); return { sub: `dbg${sub}`, name: name || 'テスト', picture: null }; }
  try {
    const r = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: String(idToken), client_id: String(env.LIFF_ID).split('-')[0] }).toString(),
    });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || !j.sub) return null;
    const pic = typeof j.picture === 'string' && /^https:\/\/[a-z0-9.-]+\.line-scdn\.net\//.test(j.picture) ? j.picture : null;
    return { sub: String(j.sub).slice(0, 64), name: clip(j.name || '', 40), picture: pic };
  } catch { return null; }
}

route('POST', '/api/report/:rid', async ({ req, env, db, params }) => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const rl = await rateLimit(db, `report:${params.rid}:${ip}`, 10);
  if (!rl.ok) fail(429, '送信の回数が多すぎます。しばらくしてからもう一度お試しください');
  const { l, t, m, c, closed } = await reportCtx(db, params.rid);
  if (closed) fail(409, closed);
  if (!m.home_team_id || !m.away_team_id) fail(409, '対戦チームが決まっていません。本部に連絡してください');
  const b = await body(req);
  const s = validateScore(m, { ...b, forfeit: null }, c.config);
  if (s.home > 99 || s.away > 99) fail(400, '得点を確認してください');
  requirePkIfNeeded(m, s);
  const line = await verifyLineToken(env, b.idToken);
  const typed = clip(b.reporter || '', 20);
  const reporter = line && line.name ? `${line.name}（LINE）` : typed;
  const r = await db.prepare(`UPDATE matches SET home_score = ?, away_score = ?, home_pk = ?, away_pk = ?, forfeit = NULL, status = 'provisional',
    updated_by = ?, updated_at = ?, reported_pic = ?, version = version + 1 WHERE id = ? AND status != 'confirmed'`)
    .bind(s.home, s.away, s.hpk, s.apk, `報告${reporter ? `：${reporter}` : '（リンク）'}`, now(), line ? line.picture : null, m.id).run();
  if (!r.meta.changes) fail(409, 'この試合の結果は、本部で確定しました。');
  await db.prepare('UPDATE report_links SET used_at = ?, used_count = used_count + 1, reporter = ?, line_name = ?, line_picture = ?, line_sub = ? WHERE id = ?')
    .bind(now(), reporter || null, line ? line.name : null, line ? line.picture : null, line ? line.sub : null, l.id).run();
  await bump(db, t.id, false); // 仮登録は保護者には見えない
  return json({ ok: true });
});

// ---------- LINEで審判・コーチが結果を報告（大会ごとの「審判用リンク」） ----------
// 本部が大会ごとのリンクを1本グループLINEに貼る。開いた人はLINEでログインして自チームを選ぶ。
// 「本部の許可あり」（既定）の大会では、本部が許可した人だけが報告できる。報告できるのは自チームの試合（審判を担当する試合を含む）だけ。
// 届いた結果は「仮登録」になり、本部が承認して初めて結果になる（試合ごとの報告リンクと同じ）
const teamReportCfg = (t) => { const s = readSettings(t).teamReport; return s && typeof s === 'object' ? s : null; };
const trApproval = (cfg) => !cfg || cfg.approval !== false; // 既定は「本部の許可あり」
const trUrl = (env, url, token) => (env.LIFF_ID ? `https://liff.line.me/${env.LIFF_ID}/team/${token}` : `${url.origin}/rep/team/${token}`);

async function teamReportCtx(db, token) {
  if (!REPORT_ID.test(token)) fail(404, 'このリンクは使えません');
  const t = await db.prepare("SELECT * FROM tournaments WHERE settings LIKE ?").bind(`%"token":"${token}"%`).first();
  const cfg = t ? teamReportCfg(t) : null;
  if (!t || !cfg || cfg.token !== token) fail(404, 'このリンクは使えません。本部に新しいリンクを確認してください');
  let closed = null;
  if (t.status === 'finished') closed = '大会は終了しました。';
  else if (t.status === 'draft') closed = '大会はまだ公開されていません。';
  return { t, cfg, closed };
}
// LINEで本人を確かめる（トークンが無い・確かめられないときは止める）
async function trLine(env, b) {
  const line = await verifyLineToken(env, b && b.idToken);
  if (!line) fail(401, 'LINEで確認できませんでした。LINEのトークからリンクを開き直してください');
  return line;
}
const trMember = (db, t, sub) => db.prepare('SELECT * FROM team_reporters WHERE tournament_id = ? AND line_sub = ?').bind(t.id, sub).first();

// 審判の割り振り（web-views.js の refereePlan と同じ計算。データベースには持たない）
function refereePlanServer(matches, mode) {
  if (!['one', 'halves', 'left'].includes(mode)) return {};
  const list = matches.filter((m) => m.home_team_id && m.away_team_id)
    .sort((a, b) => a.slot - b.slot || a.court - b.court || String(a.code || a.id).localeCompare(String(b.code || b.id)));
  const duty = {}, played = {}, plan = {};
  if (mode === 'left') { for (const m of list) plan[m.id] = { home: '審' }; return plan; }
  let flip = false;
  for (const m of list) {
    const hId = m.home_team_id, aId = m.away_team_id;
    const defH = (duty[hId] || 0) - (played[hId] || 0) / 2;
    const defA = (duty[aId] || 0) - (played[aId] || 0) / 2;
    let side;
    if (defH < defA) side = 'home'; else if (defA < defH) side = 'away'; else { flip = !flip; side = flip ? 'home' : 'away'; }
    duty[side === 'home' ? hId : aId] = (duty[side === 'home' ? hId : aId] || 0) + 1;
    played[hId] = (played[hId] || 0) + 1; played[aId] = (played[aId] || 0) + 1;
    plan[m.id] = mode === 'one' ? { [side]: '審' } : { [side]: '前審', [side === 'home' ? 'away' : 'home']: '後審' };
  }
  return plan;
}

// リンクを開いた人に見せる大会の情報（チームの一覧）
route('GET', '/api/team-report/:tok', async ({ env, db, params }) => {
  const { t, cfg, closed } = await teamReportCtx(db, params.tok);
  const cats = (await db.prepare('SELECT id, name FROM categories WHERE tournament_id = ? ORDER BY sort, created_at').bind(t.id).all()).results;
  const teams = (await db.prepare('SELECT id, category_id, name, group_label FROM teams WHERE category_id IN (SELECT id FROM categories WHERE tournament_id = ?) ORDER BY name').bind(t.id).all()).results;
  return json({ tournament: { name: t.name }, approval: trApproval(cfg), closed, liffId: env.LIFF_ID || null,
    categories: cats.map((c) => ({ id: c.id, name: c.name, teams: teams.filter((x) => x.category_id === c.id).map((x) => ({ id: x.id, name: x.name, group: x.group_label || '' })) })) });
});

// 自分（LINEのアカウント）の登録の状態と、報告できる試合
route('POST', '/api/team-report/:tok/me', async ({ env, db, params, req }) => {
  const { t, cfg, closed } = await teamReportCtx(db, params.tok);
  const line = await trLine(env, await body(req));
  const mem = await trMember(db, t, line.sub);
  const me = { name: line.name, picture: line.picture };
  if (!mem) return json({ me, member: null });
  // 名前・アイコンは開くたびに新しくする
  if (mem.line_name !== line.name || mem.line_picture !== line.picture) await db.prepare('UPDATE team_reporters SET line_name = ?, line_picture = ? WHERE id = ?').bind(line.name, line.picture, mem.id).run();
  const team = await db.prepare('SELECT id, name, category_id FROM teams WHERE id = ?').bind(mem.team_id).first();
  const status = mem.status === 'ok' || (mem.status === 'pending' && !trApproval(cfg)) ? 'ok' : mem.status;
  const out = { me, member: { status, team: team ? { id: team.id, name: team.name } : null } };
  if (status !== 'ok' || !team || closed) return json(out);
  const c = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(team.category_id).first();
  c.config = normalizeConfig(JSON.parse(c.config));
  const all = (await db.prepare('SELECT * FROM matches WHERE category_id = ?').bind(c.id).all()).results.map(parseMatch);
  const plan = refereePlanServer(all, (readSettings(t).referee || {}).mode);
  const names = Object.fromEntries((await db.prepare('SELECT id, name FROM teams WHERE category_id = ?').bind(c.id).all()).results.map((x) => [x.id, x.name]));
  const mine = all.filter((m) => m.home_team_id === team.id || m.away_team_id === team.id)
    .sort((a, b) => a.slot - b.slot || a.court - b.court);
  out.category = c.name;
  out.matches = mine.map((m) => {
    const side = m.home_team_id === team.id ? 'home' : 'away';
    return { id: m.id, label: m.label, court: courtName(c.config, m.court), start: hhmm(m.start_min), day: (c.config.dayCount || 1) > 1 ? dayOf(c.config, m.slot) + 1 : null,
      home: names[m.home_team_id] || '未定', away: names[m.away_team_id] || '未定', ready: !!(m.home_team_id && m.away_team_id),
      pk: m.stage === 'knockout' && !isLeagueLike(m), status: m.status, ref: (plan[m.id] || {})[side] || '',
      score: m.status === 'confirmed' || m.status === 'provisional' ? { home: m.home_score, away: m.away_score, home_pk: m.home_pk, away_pk: m.away_pk } : null };
  });
  return json(out);
});

// 自チームを選んで登録する（許可ありの大会では「許可待ち」になる）
route('POST', '/api/team-report/:tok/join', async ({ env, db, params, req }) => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const rl = await rateLimit(db, `trjoin:${params.tok}:${ip}`, 20);
  if (!rl.ok) fail(429, '操作の回数が多すぎます。しばらくしてからもう一度お試しください');
  const { t, cfg, closed } = await teamReportCtx(db, params.tok);
  if (closed) fail(409, closed);
  const b = await body(req);
  const line = await trLine(env, b);
  const team = await db.prepare('SELECT tm.id FROM teams tm JOIN categories c ON c.id = tm.category_id WHERE tm.id = ? AND c.tournament_id = ?').bind(String(b.teamId || ''), t.id).first();
  if (!team) fail(400, 'チームを選んでください');
  const mem = await trMember(db, t, line.sub);
  const status = trApproval(cfg) ? 'pending' : 'ok';
  if (mem) {
    if (mem.status === 'denied') fail(403, '本部が報告を許可していません。本部に確認してください');
    if (mem.team_id === team.id) return json({ ok: true });
    await db.prepare('UPDATE team_reporters SET team_id = ?, status = ?, line_name = ?, line_picture = ?, created_at = ?, decided_at = NULL, decided_by = NULL WHERE id = ?')
      .bind(team.id, status, line.name, line.picture, now(), mem.id).run();
  } else {
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM team_reporters WHERE tournament_id = ?').bind(t.id).first()).n;
    if (n >= 500) fail(409, '登録できる人数の上限です。本部に連絡してください');
    await db.prepare('INSERT INTO team_reporters (id, tournament_id, line_sub, line_name, line_picture, team_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), t.id, line.sub, line.name, line.picture, team.id, status, now()).run();
  }
  await bump(db, t.id, false); // 本部の画面に「参加の希望」を出す
  return json({ ok: true });
});

// 結果を送る（自チームの試合だけ）
route('POST', '/api/team-report/:tok/report', async ({ env, db, params, req }) => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const rl = await rateLimit(db, `trrep:${params.tok}:${ip}`, 30);
  if (!rl.ok) fail(429, '送信の回数が多すぎます。しばらくしてからもう一度お試しください');
  const { t, cfg, closed } = await teamReportCtx(db, params.tok);
  if (closed) fail(409, closed);
  const b = await body(req);
  const line = await trLine(env, b);
  const mem = await trMember(db, t, line.sub);
  const ok = mem && (mem.status === 'ok' || (mem.status === 'pending' && !trApproval(cfg)));
  if (!ok) fail(403, mem && mem.status === 'pending' ? '本部の許可を待っています。許可されると送れるようになります' : '本部が報告を許可していません');
  const mRow = await db.prepare('SELECT m.* FROM matches m JOIN categories c ON c.id = m.category_id WHERE m.id = ? AND c.tournament_id = ?').bind(String(b.matchId || ''), t.id).first();
  if (!mRow) fail(404, '試合が見つかりません');
  const m = parseMatch(mRow);
  if (m.home_team_id !== mem.team_id && m.away_team_id !== mem.team_id) fail(403, '自チームの試合だけ報告できます');
  if (!m.home_team_id || !m.away_team_id) fail(409, '対戦チームが決まっていません');
  if (m.status === 'confirmed') fail(409, 'この試合の結果は、本部で確定しました。');
  const c = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(m.category_id).first();
  c.config = normalizeConfig(JSON.parse(c.config));
  const s = validateScore(m, { ...b, forfeit: null }, c.config);
  if (s.home > 99 || s.away > 99) fail(400, '得点を確認してください');
  requirePkIfNeeded(m, s);
  const team = await db.prepare('SELECT name FROM teams WHERE id = ?').bind(mem.team_id).first();
  const who = `${line.name}（LINE${team ? `・${clip(team.name, 30)}` : ''}）`;
  const r = await db.prepare(`UPDATE matches SET home_score = ?, away_score = ?, home_pk = ?, away_pk = ?, forfeit = NULL, status = 'provisional',
    updated_by = ?, updated_at = ?, reported_pic = ?, version = version + 1 WHERE id = ? AND status != 'confirmed'`)
    .bind(s.home, s.away, s.hpk, s.apk, `報告：${who}`, now(), line.picture, m.id).run();
  if (!r.meta.changes) fail(409, 'この試合の結果は、本部で確定しました。');
  await db.prepare('UPDATE team_reporters SET used_count = used_count + 1, used_at = ? WHERE id = ?').bind(now(), mem.id).run();
  await bump(db, t.id, false); // 仮登録は保護者には見えない
  return json({ ok: true });
});

// 本部：審判用リンクの発行・設定と、参加した人の一覧
async function trAdminView(env, db, url, t) {
  const cfg = teamReportCfg(t);
  const rows = (await db.prepare(`SELECT r.id, r.line_name, r.line_picture, r.team_id, r.status, r.created_at, r.used_count, tm.name AS team_name
    FROM team_reporters r LEFT JOIN teams tm ON tm.id = r.team_id WHERE r.tournament_id = ? ORDER BY r.created_at DESC`).bind(t.id).all()).results;
  const approval = trApproval(cfg);
  return { on: !!(cfg && cfg.token), url: cfg && cfg.token ? trUrl(env, url, cfg.token) : null, approval, line: !!env.LIFF_ID,
    members: rows.map((r) => ({ ...r, status: r.status === 'pending' && !approval ? 'ok' : r.status })) };
}
route('GET', '/api/admin/tournaments/:id/team-report', async ({ env, db, params, user, url }) => {
  const t = await getTournament(db, params.id, user);
  return json(await trAdminView(env, db, url, t));
}, 'admin');
// on：リンクを作る／止める。reissue：新しいリンクにする（前のリンクは使えなくなる）。approval：本部の許可の有無（大会の管理者だけ）
route('POST', '/api/admin/tournaments/:id/team-report', async ({ env, db, params, user, url, req }) => {
  const t = await getTournament(db, params.id, user);
  const b = await body(req);
  const settings = readSettings(t);
  const cfg = { ...(teamReportCfg(t) || {}) };
  if (b.approval !== undefined) {
    if (user.role === 'operator' || user.role === 'scorer') fail(403, '本部の許可の有無は、大会の管理者が設定します');
    cfg.approval = b.approval !== false;
  }
  if (b.on === true && !cfg.token) cfg.token = randomSlug(24);
  if (b.on === false) delete cfg.token;
  if (b.reissue) cfg.token = randomSlug(24);
  await db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').bind(JSON.stringify({ ...settings, teamReport: cfg }), t.id).run();
  const t2 = await db.prepare('SELECT * FROM tournaments WHERE id = ?').bind(t.id).first();
  return json(await trAdminView(env, db, url, t2));
}, 'admin');
// 参加した人の許可・断る・取り消し（取り消すと、もう一度チームを選び直すところから）
route('POST', '/api/admin/team-reporters/:rid', async ({ db, params, user, req }) => {
  const r = await db.prepare('SELECT * FROM team_reporters WHERE id = ?').bind(params.rid).first();
  if (!r) fail(404, '見つかりません');
  const t = await getTournament(db, r.tournament_id, user);
  const b = await body(req);
  if (b.action === 'remove') await db.prepare('DELETE FROM team_reporters WHERE id = ?').bind(r.id).run();
  else if (b.action === 'ok' || b.action === 'denied') await db.prepare('UPDATE team_reporters SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?').bind(b.action, now(), user.name || user.login_id || '本部', r.id).run();
  else fail(400, '操作が正しくありません');
  await bump(db, t.id, false);
  return json({ ok: true });
}, 'admin');

// ---------- 関係者 ----------

route('POST', '/api/rel/:slug/login', async ({ req, env, db, params }) => {
  const t = await getTournamentBySlug(db, params.slug);
  if (t.status === 'draft') fail(404, 'この大会はまだ公開されていません');
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const key = `pin:${t.id}:${ip}`;
  const rl = await rateLimit(db, key, 5);
  if (!rl.ok) fail(429, `PINの入力回数が上限に達しました。${Math.ceil(rl.retryAfter / 60)}分後にもう一度お試しください`);
  const { pin } = await body(req);
  if (String(pin || '') !== t.pin) fail(401, 'PINが違います。大会本部から届いたPINを確認してください');
  await clearRateLimit(db, key);
  return json({ ok: true }, 200, { 'Set-Cookie': await issueRelative(env, t) });
});

route('GET', '/api/rel/:slug', async ({ req, env, db, params, url }) => {
  const head = await getTournamentHead(db, params.slug);
  if (!(await isRelative(req, env, head))) fail(401, 'PINを入力してください');
  if (url.searchParams.get('rev') === String(head.rev)) return json({ unchanged: true, rev: head.rev });
  return cachedPayload(`relative:${head.slug}:${head.rev}`, url.origin, async () => publicPayload(db, await getTournamentBySlug(db, params.slug), 'relative'));
});

route('POST', '/api/rel/:slug/matches/:id', async ({ req, env, db, params }) => {
  const t = await getTournamentBySlug(db, params.slug);
  if (!(await isRelative(req, env, t))) fail(401, 'PINを入力してください');
  if (t.status !== 'published' && t.status !== 'live') fail(409, '現在は結果を登録できません');
  const { m, c } = await getMatchCtx(db, params.id);
  if (c.tournament_id !== t.id) fail(404, '試合が見つかりません');
  const b = await body(req);
  const team = await db.prepare('SELECT * FROM teams WHERE id = ? AND category_id = ?').bind(b.teamId, c.id).first();
  if (!team || (team.id !== m.home_team_id && team.id !== m.away_team_id)) fail(403, '自チームの試合だけ登録できます');
  if (m.status === 'confirmed') fail(409, 'この試合は本部で確定済みです。変更は本部に連絡してください');
  const s = validateScore(m, { ...b, forfeit: null }, c.config);
  const r = await db.prepare(`UPDATE matches SET home_score = ?, away_score = ?, home_pk = ?, away_pk = ?, forfeit = NULL, status = 'provisional',
    updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status != 'confirmed'`)
    .bind(s.home, s.away, s.hpk, s.apk, team.short_name || team.name, now(), m.id, Number(b.version)).run();
  if (!r.meta.changes) {
    const cur = parseMatch(await db.prepare('SELECT * FROM matches WHERE id = ?').bind(m.id).first());
    fail(409, '他の人が先に更新しました。最新の内容を確認してください', { match: maskMatch(cur, 'relative') });
  }
  await bump(db, t.id, false); // 仮登録は保護者には見えないので、閲覧ページの読み込み直しは起こさない
  return json({ ok: true });
});
