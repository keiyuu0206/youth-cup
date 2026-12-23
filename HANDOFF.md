# INFINEX（youth-cup）引き継ぎメモ

最終更新：2026年11月　／　このメモを新しい会話に添付して「このプロジェクトの続きをお願いします」と伝えてください。

---

## 0. 新しい会話の最初に伝えること（そのまま貼り付け可）

```
少年サッカー大会運営アプリ「INFINEX」（Cloudflare Workers + D1、ビルド不要の素のJavaScript）の続きです。
添付の HANDOFF.md が全体像です。youth-cup-all.zip がソース一式、INFINEX_dev_tools.zip が検査とマニュアル作成の道具です。
前提：
・本番のデータは絶対に崩さない（データベースの構造は変えず、追加だけ。既存データは書き換えない）
・保護者向けURL（/t/…）と配布済みQRは変更しない
・変更後は関係する検査を実行し、Cloudflareと同じ組み立て（wrangler deploy --dry-run）を確認してから渡す
・小さな修正のときは、検査は関係する範囲だけでよい（使用量を節約したい）
・説明は日本語で、専門用語を避けて
```

---

## 1. 概要

- **名前**：INFINEX（Powered by INFINITY FOOTBALL CLUB）
- **用途**：少年サッカー大会の運営（組分け・日程・結果・順位・トーナメント・要項・PDF・SNS画像・保護者向け閲覧ページ）
- **構成**：Cloudflare Workers（`worker.js`）＋ D1（SQLite）。フロントはビルド不要の素のJavaScript（`web-*.js`）。全ファイル1階層。
- **デプロイ**：GitHub（リポジトリ youth-cup）にアップロード → Cloudflareが自動デプロイ（`npx wrangler deploy`）
- **マニュアル配信**：`manuals/` フォルダを Cloudflare の assets で配信（`wrangler.jsonc` に `"assets": { "directory": "./manuals" }`）。字体 `inter.woff2` も同じフォルダ。
- **ランディングページ**：https://claude.ai/artifact/XWcfcmmaNAo5Xvngv7mHKX （マニュアルPDFへのリンクあり）
- **デザイン案（キャンバス）**：https://claude.ai/artifact/J2ux9igiiKgPwgMq2NDhGN

---

## 2. ファイル構成（主要）

| ファイル | 役割 |
|---|---|
| `worker.js` | サーバー（API・認証・静的ファイル・DBの自動追加）。約70のAPI |
| `auth.js` | パスワード（PBKDF2・10万回）・署名付きCookie・ログイン試行の制限 |
| `schedule.js` / `bracket.js` / `grouping.js` / `standings.js` / `time.js` | 日程作成・トーナメント・組分け・順位計算・時刻 |
| `schema.sql` | DBの定義（初回のみ実行） |
| `web-app.js` | 画面の振り分け（/admin・/t/:slug・/r/:slug＝終了案内） |
| `web-admin.js` | 管理画面（大会一覧・大会の画面・ダッシュボード・アカウント・大会運営者のPC画面） |
| `web-score.js` | 大会運営者・スコア管理者のスマホ専用画面 |
| `web-viewer.js` | 保護者向け閲覧ページ |
| `web-views.js` | 共通部品（試合カード・順位表・審判の割り振りの計算など） |
| `web-print.js` | PDF出力（資料・掲示用・駐車券・Excelの入口） |
| `web-pamphlet.js` | パンフレット（A4横） |
| `web-poster.js` | 結果一覧・試合結果のSNS画像（Canvas）、保護者の順位表画像 |
| `web-outline.js` | 大会要項（編集・Web表示・PDF、赤字 `**…**`） |
| `web-ui.js` / `web-api.js` / `web-qr.js` / `web-xlsx.js` / `icons.js` | UI部品・API呼び出し・QR・Excel・アイコン |
| `web-relative.js` | 旧チーム関係者ページ（現在は使われない。/r/ は終了案内） |
| `app.css` | 全体の見た目。**最後に「Pitchside Paper」デザインの層**を重ねている |
| `lib.test.js` / `fuzz.test.js` / `e2e.mjs` | ロジック45件・総当たり590通り・通しテスト45項目 |
| `manuals/` | マニュアルPDF・`inter.woff2`（数字・英字用の字体、OFL） |
| `wrangler.jsonc` | **database_id と assets の設定は本番の値。上書き注意** |

---

## 3. 権限

| 権限 | できること |
|---|---|
| 全体管理者（admin） | すべて。アカウント管理（地域管理者・閲覧専用の発行） |
| 地域管理者 | 大会の登録・編集・管理、アカウント追加（大会運営者・スコア管理者の発行）。共有された大会の閲覧・コピー |
| 閲覧専用 | すべての大会の確認だけ |
| 大会運営者（role: operator） | 結果の登録・修正、ダッシュボード、時間の調整、試合・左右の入れ替え、節の番号、棄権、PDF・SNS画像、忘れ物。**PC・タブレット（幅900px以上）は管理画面の運営者版、スマホは専用画面**（［スマホ表示］［パソコン表示］で切替） |
| スコア管理者（role: scorer） | 結果の登録だけ（確定済みの修正は不可） |

- 大会運営者の許可APIは `worker.js` の `OPERATOR_ADMIN` に列挙（サーバー側でも制限）。
- 上部のボタン名は「アカウント追加」（旧「スコア管理者」）。
- **チーム関係者向けの結果登録ページ（/r/・PIN）は終了**。`/api/rel/*` は 410 を返す。PINのデータは残している。

---

## 4. 主な機能（実装済み）

**準備**：大会作成（最大4日）・カテゴリ・形式（リーグ／トーナメント／リーグ＋決勝、上位・中位・下位、順位別）・チーム（ロゴ・略称）・組分け・日程作成・形式テンプレート・要項（赤字・画像）・スポンサー・駐車券・忘れ物・大会のコピー・地域管理者への共有。

**日程の手直し**：試合のタップで入れ替え（時刻・コート）、［⇄ 左右を入れ替える］（得点も一緒に入れ替え）、入れ替え時に「第◯節」を時刻順に振り直し、［節の番号を時刻の順にそろえる］、［↶ 1つ前に戻す］（`time_history` に直近20件）。

**当日**：ダッシュボード（進み具合・得点・コートの状況・各組の順位・最近の結果）、結果の登録・承認、時間の調整（まとめてずらす／試合時間を変えて組み直す／翌日に移す）、開催中は**まだ行っていない試合どうしだけ**時刻・コートを入れ替え（他の試合の時刻は不変）、**棄権・キャンセル**（残り試合を相手の不戦勝で確定、後のトーナメントにも自動反映、取り消し可）。

**審判の割り振り**（大会の設定 `settings.referee.mode`）：`none`／`left`（一覧の左側が担当＋［左側の審判が均等になるように左右をそろえる］）／`one`（自動で均等）／`halves`（前審・後審）。表示時に計算（DBに書かない）。マークは閲覧ページ・管理画面・PDF・パンフレットに出る。

**出力**：資料PDF（A4縦）・掲示用・パンフレット（A4横・色テーマ）・Excel・要項PDF・駐車券（**選んだチームのロゴ表示**）・結果一覧（画像・PDF）・試合結果のSNS画像（組ごと・回戦ごと、写真はカテゴリごとに登録）。カテゴリの帯に［SNS画像］ボタン。

**保護者の閲覧ページ**：自チーム（黒地カード）、試合・順位表・トーナメント、大会要項、忘れ物、SNS画像（順位表・最終順位は全チーム1枚の画像で保存）、駐車券、手動の［↻ 更新］。

**その他**：バックアップ（大会単位・全データ）と復元（新しい大会として追加）、ログイン試行制限（同じIP・同じIDで10分間に10回）、今後作る大会のURLは20文字（発行済みは10文字のまま）。

---

## 5. データベース（既存データを崩さないための注意）

- 表：`tournaments categories teams matches match_officials templates rate_limits sponsors sponsor_clicks assets lost_items presets users time_history`
- アプリ起動時に**不足分だけ自動追加**（`ALTER TABLE … ADD COLUMN`、`time_history` の作成）。既存データは変更しない。
- `tournaments.settings`（JSON）に追加した主な項目：`outline`（要項）・`parking`・`snsPhotos`（カテゴリID→画像ID）・`referee.mode`・`withdrawn`（カテゴリID→棄権チームIDの配列）。PATCHは**項目ごとに上書き（マージ）**。
- 下位トーナメントの試合名は、**表示時に** `place_w`（決まる順位）から「7位決定戦」などに補正（DBの名前は古いままでも可）。
- 「1つ前に戻す」の履歴（`time_history.data`）は、`matches`（時刻・コート・節・名前）、`flips`（左右）、`results`＋`withdraw`（棄権）を保存できる。

---

## 6. デプロイ手順（変更を反映するとき）

**基本（自動）**：Claude が検査を通したあと、GitHub（keiyuu0206/youth-cup の main）に直接送る → Cloudflare が自動でデプロイ。zip のアップロードは不要。`wrangler.jsonc` は GitHub 上のものを触らない。

**手作業で反映するとき（予備）**
1. 変更したファイルを GitHub の youth-cup リポジトリのトップに「Add file → Upload files」→「Commit changes」。
2. マニュアルや字体は **`manuals` フォルダを開いた画面で**アップロード。
3. Cloudflare の「デプロイ」が「成功」になったら、画面を `Ctrl + Shift + R` で読み直す。
4. **新しいファイルを追加したときは必ずアップロード**（無いと組み立てエラーになる。過去に `schedule.js` の入れ忘れで失敗した例あり）。
5. `wrangler.jsonc` は本番の値（database_id・assets）なので、ソース一式の zip には含めていない。

初回の構築（参考）：D1 で `youth-cup-db` を作成 → `schema.sql` を実行 → `wrangler.jsonc` の database_id を設定 → シークレット `ADMIN_PASSWORD`・`SESSION_SECRET`（40文字以上）・`ADMIN_ID`（省略時 admin）。

---

## 7. 検査の方法（INFINEX_dev_tools.zip の devtests/）

ローカル：`npm install` → `npm run db:init:local` → `npx wrangler dev --port 8788`（`.dev.vars` に ADMIN_PASSWORD=test-pass など）。

| 検査 | 命令 | 前回の結果 |
|---|---|---|
| ロジック | `npm test` | 45件 合格 |
| 総当たり | `npm run test:fuzz` | 590通り 完走 |
| 通しテスト | `BASE_URL=http://127.0.0.1:8788 node e2e.mjs` | 45項目 合格 |
| バックアップ | `node backup.mjs` | 22項目 |
| 時間の調整 | `node retime.mjs` | 24項目 |
| 大会運営者の権限 | `node operator.mjs` | 20項目 |
| 棄権・開催中の入れ替え | `node wd_test.mjs` | 17項目 |
| 左右・左側の審判 | `seeddemo2.mjs`→`pkset.mjs`→`flip_test.mjs` | 11項目 |
| 試合の入れ替え・節 | `node move_test.mjs` | 6項目 |
| 全画面を開く | `seeddemo2.mjs`→`pkset.mjs`→`seed_manual.mjs`→`python3 smoke.py` | 22画面 エラー0 |
| 組み立て | `npx wrangler deploy --dry-run --outdir /tmp/wbuild` | 成功 |

- 各検査は**空のデータベースから**実行する（`fresh.sh` が「サーバー停止 → DB作り直し → 起動」を行う）。
- **注意**：サーバーが動いている最中に `.wrangler` を消すと、サーバーが壊れて検査が止まる。必ず `fresh.sh` を使う。
- 道具の置き場所の前提：`devtests/setup.sh` を実行すると、検査の道具を `/tmp/` に、画像を所定の場所にコピーする。プロジェクトは `/home/claude/youth-cup-flat` に置く想定。

---

## 8. マニュアル（INFINEX_dev_tools.zip の manual-tools/）

- 作成：`python3 make_all.py`（`build.py`＝HTML→PDF、`content_org_full.py`＝大会管理者・全体管理者、`content_staff2.py`＝大会運営者・スコア管理者＋簡易マニュアル2冊、`content_parents.py`＝保護者）。
- 画面写真：`img/`。撮り直しは `shot_all.py`（管理画面・運営者・スコア管理者）、`shotpar.py`・`shotlost.py`・`shot_m10.py`（保護者）。
- 出力先：`/mnt/user-data/outputs/manuals/`（システム用4冊）、`/mnt/user-data/outputs/quick/`（簡易マニュアル2冊）。
- システム用のマニュアルは `manuals/` に入れてデプロイし、ランディングページのリンクも差し替える。

| マニュアル | ページ |
|---|---|
| 大会管理者 | 25 |
| 大会運営者・スコア管理者 | 12 |
| 保護者 | 13 |
| 全体管理者 | 5 |
| 簡易：大会運営者／スコア管理者（システム外） | 各1 |

---

## 9. 残っている課題・次の候補

1. **マニュアルの画面写真の撮り直し**：前回の写真は、日本語が中国語の字体で写っている（字体の指定を修正済み。撮り直しのみ必要）。
2. **2段階認証（認証アプリの6桁コード）**と**管理画面の入口のURLの変更**：提案済み・未実装（必須にする権限は未決定）。段階的なロック・ログイン履歴も候補。
3. デザインの続き：管理画面の左側メニュー化、トーナメント表・星取表の見た目、SNS画像・パンフレットの初期色。
4. 審判を第三者のチームが担当する方式（`match_officials` 表は定義済み・未使用）。
5. 電波が切れたときの入力の保持（オフライン対応）。
6. `manuals/INFINEX_manual_team.pdf`（旧チーム関係者マニュアル）は不要。GitHubから削除してよい。

---

## 10. これまでに決まっていること（方針）

- **★ 改修したら `help-kb.js`（使い方のナレッジ）も同じ反映で直す。** ボタン名・タブ名・手順・できる人が変わったら該当カードを直し、新しい機能はカードを足す。カードの `ui` に書いた名前は `npm test` で画面に実在するか確かめる（消えたら失敗する）。

- 本番データは保持。DBは「追加のみ」、既存の値の書き換えは利用者の操作があったときだけ（変更前は履歴に保存し、戻せるようにする）。
- 発行済みの保護者URL・QRは変えない。
- 文言は分かりやすい日本語。専門用語は避ける。
- デザインは「Pitchside Paper」：背景 #FAFAF9・文字 #0C0A09・アクセントはライム #C8FF3D の1色（文字色にはしない）・赤 #E7000B は試合中とエラーだけ・数字は Inter・ピル型のボタン・ヘアラインのカード。
- 日本語の字体は `Noto Sans CJK JP` をヒラギノより前に指定（Android・Linuxで中国語の字体にならないように）。

## 11. 直近の変更（2026年11月・ユーザーテスト後）

- **SNS画像（Instagram向けに刷新）**：左上に大きな見出し、最終結果は表彰台（優勝＝ライムの大きなカード、2・3位＝並べたカード）、予選の順位表は組ごとの角丸カード。背景は黒地＋アクセントの光＋薄いピッチのライン（`web-poster.js` の `bgModern`・`headModern`・`footModern`）。試合結果の画像は従来のデザイン（写真つき）。
- **Safari対策**：絵文字（♾️ など）を含む文字の幅が測れない不具合に対応（`measureW`・`fillCenter`）。保存は共有の画面から写真へ（`web-ui.js` の `saveImages`）。
- **スマホの専用画面（スコア管理者・大会運営者）**：一番上に「次に入力する試合」、絞り込み（状態・コート）を記憶、入力待ちの印、大きな＋−、確定ボタンに内容を表示、確定後に「次の試合を入力」、タブは画面の下、上部はスマホで［メニュー］にまとめる。
- **決勝リーグ**：すべての進み方で［トーナメント／リーグ戦］を選べる。決勝の段のリーグ戦は引き分けを確定できる（`isLeagueLike`）。
- **その他**：得点の入力は0〜99の整数に自動でそろえる、ダッシュボードに「結果の報告待ち」とLINE用の催促文、忘れ物の写真はJPEGで自動圧縮、「結果訂正」は得点が実際に変わったときだけ、準備中の大会は担当者の画面に灰色で表示。
- **未対応**：マニュアル（PDF）は、これらの変更と新しい画面写真にまだ更新していない。
- **2026年11月11日**：［LINEで送る］（結果の報告待ちをLINEの共有で送る。大会運営者のスマホ・ダッシュボード）。予選リーグのコートの割り振りに「ブロックごと」（`config.leagueCourtMode = 'block'`。組ごとにコートを固定し交互に）を追加。PDF・Excelの「途中経過」の表記を削除。試合の入れ替えでは節の番号を自動で変えず、順でなくなったら確認を出す（`roundsOutOfOrder`・`askRenumber`）。

## 2026年11月16日：保護者の画面を確認するボタン
- スコア管理者・大会運営者のスマホ画面：大会名の右に［保護者の画面］、☰メニューに「保護者の画面を見る」（別タブで /t/大会のURL を開く）
- パソコン画面（管理者・大会運営者）：ダッシュボードの操作ボタンと左の「共有」欄に［保護者の画面を見る］
- 準備中（非公開）の大会では表示しない。承認待ちの結果は、承認されるまで保護者の画面には出ない
- 変更ファイル：web-score.js / web-admin.js / app.css / HANDOFF.md（データベース・URLの変更なし）

## 2026年11月17日：チームマスタ（全国で1つ）と都道府県の表示
- 新しいファイル：web-teammaster.js（画面側の読み取り・照らし合わせ）／teamnorm.js（サーバー側の同じ規則。2つの規則はそろえること。lib.test.js で一致を確認）
- データベース：表 team_master を追加、teams に prefecture・master_id の項目と索引を追加（初回アクセス時に自動。既存の行は変えない）
- 権限：見る＝全体管理者・地域管理者・閲覧専用／追加＝全体管理者・地域管理者／変更・削除・統合＝全体管理者と登録した地域管理者。スコア管理者・大会運営者は使えない
- 画面：ヘッダー［チームマスタ］（/admin/masters）。全体管理者だけ［これまでの大会のチームから作る］（何度押しても増えない。「名前（静岡）」は名前と都道府県に分ける。同じカテゴリの A・B は1つのクラブにまとめる）
- チームの追加：貼り付け → 一致／確認／新規の一覧 → まとめて登録。照らし合わせはブラウザで計算（サーバーの負担なし）。マスタから登録するとロゴは大会のチームに写す（マスタを後で変えても過去の大会は変わらない）
- 都道府県の表示：大会の設定 settings.teamPref（'hide' で出さない）。サーバーの loadFull で name に（静岡）を付け、元の名前は base_name。編集画面は base_name を使う
- API：GET/POST /api/admin/team-master、PATCH/DELETE /api/admin/team-master/:id、POST …/:id/merge、POST …/import、GET …/:id/logo
- 追記（同日）：これまで「名前（静岡）」と名前に書いて登録したチームも、表示のときだけ名前と都道府県に分けて扱う（withPref。保存データは変えない）。「出す」は元の名前のまま、「出さない」はかっこを外す。管理画面には base_name・prefecture・pref_in_name を渡す

## 2026年11月17日：担当の大会に削除済みの大会が残っていると保存できない不具合
- checkScope：もう無い大会のIDは外して保存（残りが空になるときは400で止め、「すべての大会」に広がらないようにする）
- 編集画面：開いたときに削除済みの大会を外す。担当があったアカウントを「選択なし（すべて）」にするときは確認を出す

## 2026年11月17日：全体管理者が、地域管理者の発行したアカウントに全体管理者の大会を割り当てても開けない不具合
- canAccess（スコア管理者・大会運営者）：担当の大会を選んであるときは、その大会だけで判断（担当に入れられるのは保存した管理者が操作できる大会だけなので安全）。担当なし（すべて）のときは従来どおり、発行した管理者の大会だけ
- checkScope(db, user, ids, prev)：自分では見られない大会でも、すでに担当に入っている大会（ほかの管理者が割り当てた大会）は残す
- GET /api/admin/scorers に scope_names（担当の大会名）を追加。地域管理者の画面では「ほかの管理者が割り当てた大会（そのまま残ります）」と表示

## 2026年11月17日：ロジックの総点検（集計・権限）
- 既存の検査：npm test 49／fuzz 590大会／e2e 45／ブロック384通り／決勝リーグ・訂正・左右・時間調整・バックアップ・入れ替え・PK すべて合格
- 新しい検査（verify.test.js、npm run test:verify）：順位表を別に書いた計算と2万リーグで突き合わせ（数字・並び・同順位・当該チーム間・抽選・完了判定）→ 不一致0
- サーバーを通した検査（devtests/agg_e2e.mjs）：8形式の大会を、棄権・仮登録→確定・不戦勝・PK・訂正・抽選を混ぜて最後まで進め、各段階で順位表・勝ち上がり・最終順位・保護者の画面を独立計算と照合 → 約1万6千件すべて一致
- 権限の総当たり（devtests/perm.mjs）：8種類のアカウント×4種類の大会×7操作＋個別15件 → 想定どおり（共有された大会のバックアップは地域管理者も取れる＝仕様）
- 画面の確認（devtests/disp.py）：保護者の画面の順位表の全行・全列がサーバーの計算と一致（スマホ・PC）
- 集計の決まり（仕様として確認済み）：不戦勝は設定の点数（既定3-0）で得失点に入る／棄権したチームのそれまでの試合結果は残る／当該チーム間の成績で一部だけ決まったら、残りは次の基準へ（当該チーム間を繰り返し当て直さない）／トーナメントの同点はPK必須

## 2026年11月18日：SNS画像「参加チームのロゴ（全チーム・組ごと）」
- web-poster.js：drawLogoPoster / openLogoPoster を追加。SNSの選択画面（管理者・大会運営者PC：openSnsChooser、大会運営者スマホ：web-score.js の snsView）から開く
- 全チーム：上に大会のロゴ・題名・日付、ロゴを自動の列数で並べる。背景は描いたサッカーグラウンド（bgGround）
- 組ごと：左上に大会のロゴ、「Group A」（A組・グループA も選べる）を大きく。背景は夜のスタジアム（bgStadium）。［すべての組を保存］で全組を一度に
- ロゴが無いチームは白い丸にチーム名。協賛は下に白いカードで並べる
- 背景の差し替え：大会の設定 settings.snsBg = { all: 画像ID, group: 画像ID }（assets に保存）。登録は大会の管理者だけ、大会運営者は登録済みの背景を使う（スコア画面用の大会データにも snsBg を渡す）


## 2026年11月22日：保護者の画面の順位表に「対戦表（星取表）」
- web-views.js：standingsView の各組のカードの下に crossTable（折りたたみ。押すと開く）。行のチームから見た ○×△ と得点、まだの試合は開始時刻。6チーム以上は横スクロール（チーム名の列は固定）
- 管理画面の順位タブにも同じ表が出る（standingsView を共有しているため）
- app.css：.st-cross / table.cross（固定する列は border-collapse: separate＋外枠の余白をスクロールの外に。iPhoneで下のマスが透けないように）

## 紹介ページ（LP）
- `/lp/` で公開（`manuals/lp/` に置いた静的ファイルを Cloudflare の assets がそのまま配信。アプリの画面・データとは別）。
- 画面の動画・画像は `manuals/lp/m/`。ローカルのデモ大会を Playwright で操作し、CDP の画面配信をコマ撮りして mp4 にしている（作り直す道具：dev tools の `lp-capture/`）。
- 「使ってみたい」ボタン：`POST /api/lp/interest`（匿名・同じIPは1日1回）、`GET /api/lp/status`（10件以上で件数を表示）。表 `lp_interest` を追加（追加のみ）。全体管理者はメニューの［紹介ページの反応］で件数を見られる。
- og:image・og:url は https://youth-cup.infinex2026.workers.dev/lp/ を前提にした絶対URL。

## 当日のチームの入れ替え
- 大会の画面のダッシュボード［チームを入れ替える］、またはチームタブの各行［入れ替え］。大会運営者（OPERATOR_ADMIN）も使える。ロック中でも可。
- POST /api/admin/teams/:id/swap（master_id＋name、または name）：teams の名前・ロゴ・都道府県・master_id を差し替え、前の値を team_swaps に記録。日程・試合・結果は触らない（枠＝チームIDはそのまま）。
- POST /api/admin/team-swaps/:id/undo：記録した前の値に戻す（新しい入れ替えから順に）。GET /api/admin/tournaments/:id/swap-masters：候補の一覧（運営者向けにロゴ無し）。
- 表 team_swaps を追加（追加のみ）。大会の GET に swaps（取り消していないもの）を含める。

## 棄権で空いた枠のトレーニングマッチ（TM）表示
- 棄権・キャンセルのダイアログに「空いた試合をトレーニングマッチ（TM）にする」。ダッシュボードの「試合の進み具合」で、棄権済みチームごとに［トレーニングマッチにする／TMの表示をやめる］。
- 結果・順位は従来どおり不戦勝（forfeitScore）。表示だけを変える：負け側（棄権チーム）を「トレーニングマッチ」、旗「TM」、状態「相手は当日調整」、スコアは出さない。
- settings.tm[categoryId] = [teamId]。各カテゴリの出力に tm_teams を付ける（公開・関係者・管理）。web-views.js の tmSide / sideInfo / statusOf で表示を切り替えるので、PDF・SNS画像なども sideInfo 経由で同じ表示になる。
- POST /api/admin/categories/:cid/tm（teamId, on）。棄権の取り消し（↶ 1つ前に戻す）で TM の記録も外す。
- TMの相手：ダッシュボードの「試合の進み具合」にTMの試合が並び、［相手を登録／相手を変更］で大会のチームから選ぶか名前を入れる。settings.tmOpp[matchId] = 名前、カテゴリの出力に tm_opp。POST /api/admin/matches/:id/tm-opponent（name、空で「相手は当日調整」に戻す）。表示だけで順位には入らない。
- 下位トーナメントの「5〜8位 準決勝」は大会全体の順位で名付ける（bracket.js：offset を足す）。以前の日程は worker.js の rangeLabels で、勝者の進む先の place_w から求めて表示だけ直す。
- 棄権チームには赤い「棄権」の印（順位表・チーム一覧・試合カード）。カテゴリの出力に withdrawn_teams。
- トーナメント表のTMは「TM」の印、スコアなし、勝ち上がる側を勝ちとして表示。順位決定戦のTMは、棄権チームがその試合に入った時点（組の試合がすべて確定したとき、またはその前の試合が終わったとき）に自動で出る。
- TMの先回り：web-views.js の tmProjection。棄権チームは組の最下位として、その組の最下位が入るトーナメントの枠と、そこから「負けて進む」枠を前もってTMにする（表示とダッシュボードの一覧）。相手も先に登録でき、組が確定して実際に入っても同じ試合IDなので残る。最下位にならなかった場合は、確定した時点で実際の枠に切り替わる。

## 大会のチーム → チームマスタへの反映
- 大会の画面 → チームタブ［マスタへ反映］（全体管理者・地域管理者）。GET /api/admin/tournaments/:id/master-diff で違いを出し、POST .../master-sync で選んだ項目だけマスタを書き換える。大会のチーム（teams）は変えない。
- 「マスタが空」（ロゴ・都道府県）は最初からチェック、「両方にあって違う」はチェックなし（マスタのほうが正しいこともあるため）、「マスタに無いチーム」は追加するかを選ぶ。変更できるのは canEditMaster の範囲だけ。

## 大会の作り方（かんたん／多機能）
- tournaments.settings.mode = 'simple'（無ければ多機能）。作成ダイアログで選ぶ。かんたんは大会名・日付・会場・カテゴリ名だけで、カテゴリも一緒に作ってチームタブへ。
- かんたんでは出さない：参加費・領収書（タブ）、SNS画像、忘れ物（管理・運営者スマホ・保護者の画面）、クラブのサイトへの一般公開（/open の一覧にも載せない）。
- 大会の画面の［作り方］で切り替え。データは消さない（表示する機能が変わるだけ）。一覧に「かんたん」の札。
- 大会当日の「開催中に切り替えますか」は、日程が無い大会では聞かない。

## 販売用環境（cup.infinex.cloud）の土台
- `wrangler.sales.jsonc`：販売用（infinex.cloud のアカウント）の設定。Worker名 `infinex-cup`、D1 `infinex-cup-db`、独自ドメイン cup.infinex.cloud、`EDITION=sales`。
- 販売用の Workers Builds はデプロイコマンドを `npx wrangler deploy -c wrangler.sales.jsonc` にする。INFINITY用（wrangler.jsonc）はそのまま。
- まっさらなデータベースのときだけ、初回アクセスで schema.sql の表を自動で作る（既存DBでは何もしない）。schema.sql は Text として同梱。

## 販売用：メールのリンクでログイン・新規登録（EDITION=sales のときだけ）
- `/api/auth/config`・`/api/auth/request`（メール送信、登録の有無は外から分からない）・`/api/auth/verify`（画面のボタンでPOST。リンクは30分・1回だけ、ハッシュで保存）。表 `login_tokens`（追加のみ）。
- 新規登録すると `users` に role='region'、login_id=メールアドレス、name=団体名で作る（パスワードは使わない）。団体ごとの範囲は既存の地域管理者の仕組み（owner_id）。
- 必要な設定（販売用のCloudflare）：`RESEND_API_KEY`、`MAIL_FROM`（例：INFINEX 大会運営 <noreply@infinex.cloud>）、受付開始は `SIGNUP_OPEN=1`。ローカル確認は `--var MAIL_DEBUG:1`（送らずに画面にリンクを出す）。
- 大会運営者・スコア管理者・全体管理者は、ログイン画面下の「IDとパスワードでログイン」から。
- ログインの保持：メールでログインした団体は30日。管理画面を開くたび（/api/admin/me、1日1回まで）30日後まで延ばす。INFINITY・ID/パスワードのログインは7日のまま。

## 販売用：料金プランの上限（EDITION=sales のときだけ・全体管理者は対象外）
- `users.plan`（追加のみ）：空＝無料、`paid`＝有料、`ended`＝契約終了（閲覧のみ。大会の削除だけできる）。大会運営者・スコア管理者は発行した団体のプランに従う。
- 無料：大会1つ・1大会10チーム。有料：大会20・チームは通常の上限。両方とも1大会1カテゴリ。`PLANS`・`mustTournamentRoom`・`mustTeamRoom`（大会作成・コピー・復元・カテゴリ追加・チーム追加で確認、エラーは402）。
- 無料の「次の大会」：コピーで `replaceSource:true` → 作成後に元の大会を削除（`deleteTournamentData`）。画面は確認のチェックが必要。
- 全体管理者の「アカウント」画面で団体のプランを手動で切り替えられる（支払いの仕組みができるまで）。`/api/admin/me` の `plan` で一覧にプラン表示。

## 販売用：有料プランの支払い（Stripe。大会運営専用の Stripe アカウント）
- `/api/billing/checkout`（Checkout の URL。metadata.app=infinex-cup・uid）・`/api/billing/portal`（カスタマーポータル）・`/api/stripe/webhook`（署名確認・`stripe_events` で重複を除く・metadata.app が違う通知は無視）。
- users に追加：stripe_customer_id・stripe_subscription_id・sub_status・period_end・cancel_at。契約が active/trialing/past_due なら plan=paid、canceled/unpaid/incomplete_expired なら plan=ended（閲覧のみ。/api/billing/ は使える）。
- 設定：`STRIPE_SECRET_KEY`・`STRIPE_PRICE_ID`・`STRIPE_WEBHOOK_SECRET`。Webhook：https://cup.infinex.cloud/api/stripe/webhook（checkout.session.completed、customer.subscription.created/updated/deleted）。

## 販売用：チームマスタは団体ごと
- `masterOwners(env, user)`：販売用の団体（と配下の大会運営者）は自分の団体のマスタだけ。全体管理者はすべて（集約して見られる。一覧に団体名が出る）。INFINITYは今までどおり全員共通。
- `MASTER_SHARED=1` にすると、全体管理者のマスタ（共通）を各団体も使える（変更は不可）。既定はオフ。
- 範囲を入れた所：一覧・ロゴ・追加/変更の重複確認・統合・チーム追加（findMaster・master_id）・当日の入れ替え・大会→マスタへの反映。
- 販売用：団体ごとに発行できる大会運営者は5人・スコア管理者は10人まで（STAFF_LIMIT。停止中も数に入る）。
- 販売用の呼び方：全体管理者 →「システム管理者」（画面の SUPER()、マスタの持ち主の表示）。INFINITYは「全体管理者」のまま。かんたん作成のカテゴリはU7〜U12のボタンから選ぶ。
- 販売用の規約：/terms・/privacy・/legal（manuals/terms.html など、doc.css）。2026年12月1日制定、問い合わせ support@infinex.cloud。新規登録は同意のチェックが必要（agree）、有料プランの申し込み前に確認の画面。
- 販売用のトップ（/）は紹介ページ（ASSETS 経由で /lp/ を返す）。SIGNUP_OPEN なら <html> に is-open を付け、料金表・「無料で始める」・規約リンクを表示（.only-open / .only-soon）。/lp/ は lp.js が /api/lp/status の open で切り替え。INFINITYは今までどおり近日公開の表示。

## 販売用：システム管理者の運営画面・招待リンク
- システム管理者（販売用の全体管理者）は大会を作らない（作成・コピー・復元は403、画面のボタンも出さない）。大会一覧の上に登録状況（団体数・無料・有料・招待・契約終了・大会数）と「団体・契約と招待リンク」「チームマスタ（全団体）」。
- `/api/admin/ops/summary`、`/api/admin/invites`（GET/POST/DELETE）。表 `invites`（追加のみ・リンクはハッシュ）。
- 招待リンク：`/admin?invite=…`（24時間・1人だけ）。新規ならその場で登録・ログイン、ログイン中の団体ならその団体に適用。登録済みのアドレスでログインしていないときは断る（他人のアカウントを書き換えないため）。users.plan='invited'（PLANS.invited＝有料と同じ上限・支払いなし・期限なし）。
- 販売用：システム管理者が団体（登録者）を削除できる（/api/admin/orgs/:uid と /delete。団体名の入力で確認。大会・チームマスタ・テンプレート・プリセット・発行元・発行したアカウントもすべて削除。有料契約中は同意のうえ Stripe の契約をすぐ解約）。発行した領収書の控え（receipts）は会計の記録として残る。

## 2026-12-07 要望対応（INFINITY・販売用の両方）
- 時間の調整に「選んだ試合だけずらす」（retime op 'picked'、ids と minutes。コートでまとめて選べる。元に戻すも可）。
- 時間ずれの表示：コートごとに「結果がまだの一番早い試合」を今の試合とみなし（statusOf / currentOnCourt）、予定の終わりから40分以内なら「試合中」、その後の予定時刻を過ぎた試合を「遅れています」。40分を超えたら入れ忘れとみなして時計どおり。管理の日程表でも「試合中」「遅れ」に色。
- 棄権チームは順位の数字を出さない（worker の withdrawnRanks：standings の行と finalRanking に rank:'棄権'・withdrawn:true、最終順位では一番後ろへ。勝ち上がりの計算はそのまま）。順位表の順位欄は「–」＋棄権の印。
- 保護者画面に「最終順位」タブ（トーナメントがある大会）。トーナメントのタブからは最終順位を外した（ctx.noRanking）。
- SNS画像「トーナメント表」（web-poster の drawBracketImage / openBracketPoster）：紺の背景、左にチーム（組・順位の札）、右へ線、16チームなどは左右から中央の決勝へ。結果が入ると勝者の線に色と点数。3位決定戦などは下に1行。

## 結果報告をLINE（LIFF）から：LINEの名前・アイコン付き（INFINITYだけ）
- wrangler.jsonc の vars に `LIFF_ID`（2013046368-YvNbehsk、LINEログインチャネル 2013046368 の LIFF）。`keep_vars: true`（ダッシュボードの変数を消さない）。販売用は LIFF_ID なし＝今までどおり。
- LIFF のエンドポイントURL：https://youth-cup.infinex2026.workers.dev/rep 。報告リンクは `https://liff.line.me/<LIFF_ID>/<リンク番号>` で発行（古い /rep/<番号> も使える）。
- /rep?liff.state=… は web-report の liffLanding（liff.init が /rep/<番号> へ移動）。報告ページは LINE の中なら liff.getProfile で名前・アイコンを表示し、送信時に IDトークンを送る。サーバーは https://api.line.me/oauth2/v2.1/verify（client_id＝チャネルID）で確かめ、名前「〇〇（LINE）」とアイコンを保存（report_links.line_name/line_picture/line_sub、matches.reported_pic。追加のみ）。確かめられなければ手入力の名前。
- CSP：/rep だけ static.line-scdn.net などを許可。アイコン表示のため img-src に profile.line-scdn.net を追加。
- オープンチャットはLIFF非対応（名前が取れないことがある）。

## 参加チームのロゴ（SNS画像）の背景と形（2026-12-08）
- 写真が無いときの背景を描き直し：bgDesign（ネイビー×光／ブラック×ゴールド／レッド／ピッチ（芝））。斜めの光の帯・大きなピッチのライン・網点・細かい粒・周辺を暗く。以前のグラウンド・スタジアムも「以前の背景」で選べる。既定は navy。
- 形（SIZES）に reel（1080×1920）を追加。ラベルは「投稿（縦 4:5）／投稿（正方形 1:1）／ストーリー／リール」（SNS_SIZE_OPTS）。
- safeArea(size)：ストーリーは上下230px、リールは上250・下400pxを空ける。順位表・トーナメント表・最終結果も reel では下を400px空ける（lift）。
- drawLogoPoster は u=W/1080 で拡大縮小し、全サイズ対応。保存データは変えていない（o.size / o.bg は画面の中だけ）。

## スマートフォンの運営画面に「運営」タブ（2026-12-08）
- web-ops.js を新設：時間の調整（openRetime）・棄権（openWithdraw）・TMの相手（openTmOpponent）・warningsList を web-admin.js から移した。管理画面は薄い呼び出しだけ。worker.js の配信一覧に /web-ops.js を追加。
- web-score.js：大会運営者（運営者モードを含む）に「運営」タブ。開くときに /api/admin/tournaments/:id（運営者も読める）を読んで、管理画面と同じダイアログを開く。棄権したチームのTM切り替え・TMの相手の登録もここから。
- 順位タブの「全試合が終わったチーム」の棄権の判定を cat.withdrawn_teams から取るように修正（運営画面の大会データには settings.withdrawn が無かった）。
- 棄権の取り消しは［時間の調整］の［直前の調整を元に戻す］（棄権も履歴に入る）。ダイアログの説明文もそう直した。

- 運営のスマートフォン画面の「承認待ち」に、LINEから報告した人のアイコンが出ていなかったのを修正（/api/score/tournaments/:id で承認待ちの試合だけ reported_pic を付ける。保護者の画面には出さない）。

## 審判用リンク（LINEで結果報告・大会ごとに1本）（2026-12-08）
- URL：https://liff.line.me/<LIFF_ID>/team/<token>（LIFFの入口 /rep が /rep/team/<token> へ移す）。token は tournaments.settings.teamReport.token（設定の一括保存では変えられない。専用API だけ）。
- 表 team_reporters（追加のみ）：LINEの sub ごとに 1行。status pending/ok/denied。大会削除で消す。
- 本部の許可：settings.teamReport.approval（既定 true＝許可あり）。false のときは pending も ok 扱い。切り替えは大会の管理者だけ（運営者は許可・断るだけ）。
- 報告できるのは自チームの試合だけ（審判は試合をする2チームのどちらかが担当する仕組みなので、審判の試合も自チームの試合に含まれる）。審判の印は refereePlanServer（web-views.js の refereePlan と同じ計算）で付ける。
- 送った結果は「仮登録」。updated_by「報告：名前（LINE・チーム名）」、reported_pic にLINEのアイコン。
- API：GET /api/team-report/:tok、POST …/me・…/join・…/report（どれも idToken を LINE に問い合わせて確認）。本部：GET/POST /api/admin/tournaments/:id/team-report（on・reissue・approval）、POST /api/admin/team-reporters/:rid（ok・denied・remove）。運営者も使える（OPERATOR_ADMIN）。
- 画面：管理画面ダッシュボード右の「共有」、スマートフォンの運営タブ（許可待ちがあるとタブに件数、パネルが上に出る）。
- 手元の確認：wrangler dev に --var LINE_DEBUG:1 を付けると idToken "debug:<番号>:<名前>" で通る（本番では設定しない）。

## LP（販売用）：LINEで結果報告のセクションを追加（2026-12-08）
- #line-report（NEW・LINE）を「当日」の次に追加。画像 m/tr_list・tr_approve・tr_panel（600×560）。以降のセクションは alt を交互に付け直し。
- 当日の箇条書き（選んでずらす・TM・試合中の色・スマホの運営画面）、報告リンクの説明（LINEの名前とアイコン）、SNS（投稿・ストーリー・リール、トーナメント表・参加チームの画像を追加）、保護者（最終順位タブ）を更新。
- 販売用で LINE の機能を使うには wrangler.sales.jsonc の vars に LIFF_ID（cup.infinex.cloud/rep を入口にした LIFF）が必要。
- 販売用の LIFF_ID：2013048264-7GGSKv4p（チャネル 2013048264・INFINEX 用。入口 https://cup.infinex.cloud/rep）。wrangler.sales.jsonc に keep_vars:true も追加。
- LPの画面写真を、仮想のチームロゴ付きで撮り直し（/home/claude/crests/gen.py で24チームのエンブレムを作成、/tmp/lp/seedlp.mjs でロゴ付きの大会を作る）。保護者の区画を「保護者も、監督・コーチも、自チームを選ぶだけ」に変更し、2画面（parent_pick → parent_my）にした。

## 運営のスマホ画面で別の大会が開く件・カテゴリは1大会1つ（2026-12-08）
- web-score.js：アドレスが /admin/t/<id> のときはその大会を開く（前に開いた score:tid より優先）。開いた大会に合わせてアドレスを書き換え、一覧では /admin に戻す。大会を切り替えるとき前の大会のデータを消す。
- カテゴリの追加は INFINITY用・販売用とも1大会1つ（サーバーで止める。すでに複数ある大会はそのまま）。oneCategory() は常に true。大会のコピー・取り込みの制限は今まで通り（販売用だけ）。
- 大会の一覧（tourCard）：押したカードに「開いています…」と枠、ほかのカードを薄くして押せなくする（15秒で元に戻す）。通信が遅いとき、どの大会を押したか分からなくなるのを防ぐ。
- 画面の切り替え（navigate）：一番上へのスクロールを、次の画面を描いたあとにした。先にスクロールしていたため、大会一覧の下の方の大会を押すと、読み込みの間だけ一覧の先頭（別の大会）が見えていた（利用者の画面録画で確認）。

## 大会運営者・スコア管理者の発行画面（2026-12-08）
- 担当する大会：最初はすべてにチェック。外した大会だけ担当外。すべてにチェックのときは「すべての大会」（scope 空＝これから作る大会も）で保存。0件は保存させない。ほかの管理者が割り当てた大会（otherIds）は保存時に残す。
- 選ぶ一覧：開催中→公開中→準備中、終了した大会は「表示」で開く。9大会以上で検索欄。
- 一覧の担当表示：すべて／2大会まで名前／3大会以上は「n大会（担当外：…）」で押すと一覧。
- 大会の画面の先頭に「いま操作している大会」（カテゴリ・大会名を省略せず・状態・期間・会場、左にカテゴリの色）。スマホでは上の帯の状態の札を隠して大会名に幅を回す。

## Stripe の本番切り替えへの備え（2026-12-09）
- users.stripe_live（追加）：Webhook の livemode を記録。stripeLive(env)＝鍵が sk_live/rk_live。テストで作った顧客・契約は本番の鍵では使わない（申し込みは新しい顧客で、契約・お支払いの画面は開かない、団体の削除時の解約はしない）。
- テストで有料にした団体は、本番切り替え後に「団体・契約・招待」からプランを無料に戻す。
- LP（スマホ）：ファーストビューの見出しのすぐ下に2画面（.hero-sp、右側の画像はスマホでは隠す）。当日の「審判から結果」「スマホで点数入力」のカードは、見せたい部分を切り出した画像（card_report・card_score、600×560）に。dash.webp をロゴ付きの大会で撮り直し。lp.css?v=5。
- LPのヒーローを「組合せも、大会要項も、自動でできる。」に変更（WordやExcelで作っていた資料が自動で、を訴求）。画面は hero_kumi（組合せ・日程表）＋ hero_youkou（大会要項）、間は「＋」（.duo-plus）。description/og も合わせて変更。lp.css?v=6。
- LP：「自動でできる」→「簡単にできる」（ヒーロー・説明・チェック・かんたん作成の区画・description/og）。ヒーローの大会要項は全文の縦長画像（hero_youkou 600×1980）を .phone-scroll で画面内をゆっくり上下に流す（object-position のアニメーション、動きを減らす設定では止める）。lp.css?v=7。
- LP：保護者・監督・コーチの区画をヒーローのすぐ下へ（その下に利用シーン）。大会要項の画面はスクロールをやめ、上からスマホの画面の比率で切り取った静止画に（地図は写らない）。lp.css?v=8。
- LP：INFINITY FOOTBALL CLUB の表示（Supported by の区画・エンブレム画像 m/infinity.png・準備中の © 表記）を削除。許可が出たら git の履歴から戻す。
- LPの資料の画像（pdf_schedule・star・bracket・outline・parking）を、INFINITY の名前が出ない例の大会で作り直し。og.png も新しい見出しで作り直し（/home/claude/og/og.html）。

## LP リニューアル（2026-12-11）：課題 → 解決の構成
- 並び：ヒーロー（要項づくり、組合せ、勝ち点計算。その手作業、ひとつのアプリで終わらせる。資料3枚を重ねた絵 .docs）→ 課題（#pain 4つ）→ 解決の流れ（#flow：要項→組合せ→勝ち点・順位→トーナメント→当日の遅延・棄権）→ 利用シーン → これまで／INFINEXなら（#why）→ 準備の動画（#how）→ 当日の本部（#matchday）→ 保護者・コーチ（#parents）→ LINE報告 → 参加費 → 資料 → 機能 → 使う人 → 安心 → 料金 → FAQ → 最後。
- ナビ・description・og.png も新しい訴求に。lp.css?v=9。
- LPヒーロー：資料の絵に小さなスマホ（順位表 hero_parent）と「スマホでも見られる」を追加。当日のカード「審判から結果」「スマホで点数入力」を1枚「結果は、本部でも審判からでも」にまとめ、2枚並び（.cards2）。lp.css?v=10。
- LPヒーローの小さなスマホ：ふち・角の丸み・カメラを割合で指定し、画面の上に黒い帯（状態表示の場所）を取って、画面に収まるように。lp.css?v=12。

## 触れるデモ（販売版のみ）・LPの料金表記の見直し
- `/demo` → デモ大会の保護者ページへ。`/demo/op` → 書き込み不可の運営アカウント（login_id `demo-operator`）でログインし `/admin/t/<id>` へ。
- デモ大会は `demo/demo-bundle.json` を初回アクセス時に復元（settings.demo=true）。既存データには触れない（追加のみ）。
- デモ運営は GET 以外を 403（`code:'demo'`）。「確認する」だけの試し計算（`dryRun:true`）は通す。
- LP：ファーストビューにデモ導線、スマホのヘッダーにページ内リンク、料金に自動更新・返金なし・解約後の扱い・大会の数え方・無料プランの削除注意、フッターに運営者。
- privacy：「使ってみたい」ボタンの記述を削除。
- デモを終える：紹介ページの「無料で始める」（/admin?signup=1）・「ログイン」（/admin?start=login）・メールのリンク、運営画面のログアウト、帯の「デモを終わる」でデモのログインを外す。デモ前にログインしていた場合は、その状態（Cookie `admprev`）に戻す。
- 規約などの別URL（/legal/tokushoho、/tokushoho、/privacy/…、/terms/… など）は正しいページへ転送。存在しないURLはログインの案内ではなく「ページが見つかりません」を表示（web-app.js notFound）。
- 試合結果（SNS画像）：新デザイン「速報（紺と金・Instagram 4:5）」を標準に（web-poster.js drawMatchFlash）。従来は「以前のデザイン」で選べる。見出し・帯・下の帯の文字は編集可。6試合以上は既定で4試合ずつ。
- スマホで印刷：1枚ものの用紙（駐車券・掲示用・パンフレット）は、余白が大きくても入る縦の枠（178×258mm）にし、横向きの用紙は中身を90度回して縦の用紙に収める（web-print.js runPrint の .pmob）。PCは従来どおり。

## 利用者フィードバック対応（表彰の確認・閉会の確認・お知らせ・LINEの定型文・SNSまとめ・試合名）
- web-closing.js（新規）：awardsCard（表彰の確認。順位決定戦ごとに決定／これから／結果が未登録／承認待ち）、closingView（閉会の確認：チームをタップ→順位・参加費・未確定の試合・メモ・確認済み）、noticesPanel／noticeBox（お知らせ）、openTemplates／pickTemplate（LINEの定型文）。
- 新しいテーブル（追加のみ）：notices（大会ごと、画像は /img/n/:id）、closing_checks（大会×チーム）、msg_templates（団体ごと。運営者・スコア管理者は発行した管理者のもの。デモは 'demo'）。
- 画面：PCの管理画面に「閉会の確認」「お知らせ」タブ、ダッシュボードに表彰の確認と「LINEの定型文」。スマホの運営に「閉会」タブ、順位タブの上に表彰の確認、運営タブにお知らせ・定型文。保護者の画面のいちばん上にお知らせ（一般公開のページには出さない）。
- 試合名（表示だけ）：2つの順位が決まる試合は「7位・8位決定戦」。1試合だけのトーナメントはトーナメント名を付けない。「3位決定戦」はそのまま（worker.js pairLabels）。
- SNS画像：出力の範囲に「トーナメント・順位決定戦（すべて）」「◯:◯〜の試合」を追加（順位決定戦が1試合ずつの画像にならないように）。
- LINEで送る文：大会要項から「会場でのお願い」（注意・連絡事項／施設案内などの見出し＋駐車券＋お知らせ）・「結果の報告方法」（定型＋審判用リンク＋保護者用URL）・「レギュレーション」（競技規則／競技日程／順位決定方法／審判などの見出し）を自動で作る（web-closing.js outlineMessages）。見出しは名前で振り分け。登録した定型文は下に残す。
- 大会の一覧を日付の順（アジェンダ）に：月の見出し、日付の欄（今日・明日・◯日後、土日の色）、大会のない日は「予定なし」で1行に、上に2週間の帯、過去の大会は下にまとめて折りたたみ（web-ui.js agendaList）。管理者の一覧・大会運営者の担当の大会（PC・スマホ）で使う。
- 管理者の一覧は1行の大会（tRow：ロゴ・状態・大会名・会場・カテゴリの札（進み具合を背景の色で）・コピー）。カテゴリの札を押すとそのカテゴリを開く。
- 担当の大会のカード（tourCard）も細く：カテゴリと状態を1行目に横並び、日付は一覧の見出しにあるので省く。
- 検索エンジン向け：/robots.txt（販売用は紹介ページ・規約だけ許可、大会のページ・管理画面は除外。INFINITY版はすべて除外）、/sitemap.xml（販売用のみ）。画面にないURLは、表示はそのまま「ページが見つかりません」で、HTTPは404（worker.js isAppPath）。
- 印刷プレビュー（スマホ）：用紙を画面の幅に縮めて表示（横スクロールなし）、「閉じる」「この内容でPDFを作成」を下に固定、ページの分け方は折りたたみ、手動の改ページの調整はPCのみ（web-print.js openPreview の mobile）。
- スマホ（iPhone・Android、幅800px未満）で印刷するときは、印刷の間だけ viewport を width=800 にして、A4の幅で割り付けさせる（画面の幅390pxのまま割り付けると表が折り返されページが増える）。afterprint か、印刷後に画面に触れたら元に戻す（web-print.js runPrint）。

## 使い方を聞く（AIの案内・2026-12-17）
- 右下の［？ 使い方を聞く］（管理画面・本部の画面、ログイン中だけ。web-help.js を web-app.js の /admin で読み込む）。
- ナレッジ：`help-kb.js`（1枚＝1つのやりたいこと。who・ed（all/sales/infinity）・where・steps・notes・words（言い換え）・ui（画面の名前））。`searchKB` で質問に合うカードを選ぶ（文字の重なり＋言い換え。「チーム」「大会」などは弱く）。
- API：POST /api/help/ask（auth 'score'。デモ・閲覧専用も可）、GET /api/help/suggest（よく聞かれること）。
- AI：Cloudflare Workers AI（wrangler の `"ai": { "binding": "AI" }`）。モデルは @cf/google/gemma-4-26b-a4b-it → だめなら @cf/qwen/qwen3-30b-a3b-fp8。選んだカード（最大4枚）だけを渡し、ナレッジにないことは「分かりません」と答えさせる。
- 無料枠を守る：1日の合計 HELP_DAILY（既定200回）・1人 HELP_PER_USER（既定30回）。超えた日・エラーのときは検索の結果だけを返す（reason: limit / error / off）。表 help_usage・help_log（質問の記録。ナレッジの見直しに使う）を追加（追加のみ）。
- 手元の確認：AIのバインディングは手元では使えない（Cloudflareに接続できない）ため、`wrangler.local.jsonc` / `wrangler.sales.local.jsonc`（"ai" を外した写し。Gitに入れない）で起動し、`--var HELP_FAKE_AI:1` で決まった文を返させて画面を確かめる。
- AIが動かないとき：全体管理者・大会の管理者で［使い方を聞く］の下の［AIの動作を確認する（管理者向け）］を押す（中身は `/api/help/diag`）と、AIごとに動いたか・失敗の理由が出る。答えが作れなかったときは、全体管理者・大会の管理者には画面にも「管理者向けの詳しい理由」が出る。AIは Gemma 4 → Qwen3 → Llama 3.1 8B の順に試す。

## エキシビジョン・余興／トレーニングマッチ（2026-12-17）
- 保存先：`tournaments.settings.events[カテゴリID]`（配列・最大60件）。DBのテーブル追加なし。試合（matches）とは別物で、順位・トーナメントには一切入らない。
- 1件の形：`{id, kind:'ex'|'tm', title, day, start(分), len(分), courts:[0始まり], home/away:{id}|{name}, hs, as, note}`。
- API：`POST /api/admin/categories/:cid/events`（`{action:'save', ev}` / `{action:'delete', id}`）。審判は不可、大会運営者は可（OPERATOR_ADMIN に events）。
  - TM はコート1つ・2チーム別・そのコートが空いていること（試合やほかの枠と重なれば 409）。
- 画面：web-events.js（入力・一覧）。PCは［組み分け・日程］の表に紫/青の行＋空き枠の［＋ TM］、スマホは［運営］タブ、保護者は日程に時刻順で混ざる（web-views.js の scheduleView）、PDFは日ごとの表の下に一覧。
- エキシビジョンの「重なる試合をずらす」：保存後に retime の `picked` を呼ぶ（そのコート・その日のまだの試合を、重なり分まとめて後ろへ）。［↶ 1つ前に戻す］で戻せる。
- エキシビジョンには `scope`（'all'＝全体の休憩：全コートを止め、ずらすのも全コート／'court'＝1コートだけ：ずらすのもそのコートだけ）と `gap`（終わった後の空き時間・0〜120分）がある。ずらす分＝終了＋gap −重なる最初の試合の開始。scope 'all' の時間帯は全コートにTMを入れられない（409）。scope のない古い枠はコートの数で判定。
- 注意：バックアップの復元・大会のコピーには events が付いていかない（カテゴリ・チームIDが変わるため）。

## 紹介ページ（販売用）の検索・AI対策（2026-12-20）
- manuals/lp/index.html：canonical（https://cup.infinex.cloud/）・og:site_name・og:locale・twitter:*・robots(max-image-preview:large)・apple-touch-icon・llms.txt への alternate を追加。規約3ページ（legal/privacy/terms）に description と canonical。
- worker.js：トップ（/）を返すときに構造化データ（JSON-LD：Organization・WebSite・SoftwareApplication・FAQPage）を </head> の前に入れる（lpJsonLd）。料金（offers）は受付中（SIGNUP_OPEN）のときだけ。よくある質問はページのHTMLの <details> から読む（lpFaq。only-open／only-soon の出し分けも合わせる）ので、質問を直せば自動で揃う。
- /llms.txt（販売用だけ）：AI向けの説明（機能・料金・よくある質問・リンク）。機能の一覧は LP_FEATURES、説明は LP_DESC（機能を増やしたらここも直す）。
- sitemap.xml に lastmod（SITE_UPDATED）。紹介ページを直したら日付を更新する。

## 写真販売用の書き出し（INFINITY版だけ）
- ダッシュボードの［写真販売用に書き出す］と `GET /api/admin/tournaments/:id/photo-export` は INFINITY版だけ。販売版ではボタンを出さず（web-admin.js の SALES）、APIも404。
- 紹介ページ「準備は、貼り付けて…」の手順⑤は、prep2.mp4 が終わったあとに m/share.webp（URL・QR・LINE・保護者のスマホを並べた1枚）を4.5秒重ねて光らせ、頭に戻る（lp.js の showStill。動画はloopなし）。share.webp のQRは https://cup.infinex.cloud/demo を指す。

## 見やすさ・押しやすさの見直し（2026-12-23）
データベース・API・URL・ログインの変更なし。画面（web-*.js・app.css の末尾のまとまり）だけ。
- 保護者：絞り込み［すべて・自チーム・これから・終了］が審判の説明に押されて幅0になっていた不具合を修正（.toolbar を折り返す）。お知らせ・忘れ物の全文は「試合」だけに出し、ほかのタブは1行の入口（mini-bar）。忘れ物は流れる文字をやめて件数＋1件目。順位表の長いチーム名は2行まで。
- 運営・スコアのスマホ：［更新］と［？］は上の帯（headHelp・head-refresh）。下の切り替えは5つ（試合・運営・順位・閉会・その他）。参加費・忘れ物・SNS画像は［その他］の中（st.tab の値は fees／lost／sns のまま）。
- 管理画面：数字のまとめ（statsStrip）はダッシュボードだけ。ロックの案内は設定・チーム・組み分けのタブの下だけ（lockHere）。使う回数の少ない操作は details.more-fold に折りたたみ（［棄権・チームの入れ替えなど］［バックアップ・復元］）。幅959px以下は cat-bar を display:contents にして、タブだけを上に残す。結果の入力は幅640px以下で1チーム1行。
- 端末をダーク表示にしても、画面は明るい表示のまま（以前からの動き）。

## チームロゴの背景の透明化・描き直し（2026-12-23）
- チームロゴの画像を選ぶと「ロゴの確認」が開き、「きれいに描き直す」「背景だけ透明」「白いふちも残す」「元の画像のまま」から選んで使う（自動では置き換えない）。対象はチームマスタの追加・編集、大会のチームの編集、貼り付け登録の新しいチーム。大会のロゴ・スポンサーなどは従来どおり。
- web-logo.js（画面と案の作成）、web-logo-engine.js（加工エンジン。使うときだけ読み込む）。処理はすべてブラウザの中で、AI・外部サービス・新しいテーブルは使わない。
- 保存は従来と同じ data URL。大きさは 160px → 320px（目安 90,000文字まで。超えるときは小さくする）。SVG は加工せずそのまま。
- 描き直しは、ロゴ部分が 400px 以上で、細部が失われない（report.ok）ときだけ出す。小さい画像は文字が崩れるため出さない。
- 白いふち取りが背景の白とつながっているロゴは、どちらが正しいか機械では決められないので「白いふちも残す」を並べる。
- web-logo-engine.js はロゴロッカーの切り抜き処理から使う部分だけをまとめて出力したもの（esbuild）。
