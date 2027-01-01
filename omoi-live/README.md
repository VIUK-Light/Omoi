# Omoi Live

Omoi の対話モードと授業モードのルーム同期サーバー。
Cloudflare Workers + Durable Objects で動く。UI は `public/`、API と WebSocket は `src/`。

## Omoi School の共有セット

公開前に Worker と同じアカウントに非公開の R2 バケット `omoi-school-lessons` を用意します。`wrangler.jsonc` の `LESSONS` が参照します。公開ドメインやバケットへのブラウザ用アクセス権は不要です。初回の設定例は以下のとおりです。既存のバケットやルールは再作成せず、設定を確認します。

```sh
npx wrangler r2 bucket create omoi-school-lessons
npx wrangler r2 bucket lifecycle add omoi-school-lessons expire-lessons lessons/v1/ --expire-days 365
npx wrangler r2 bucket lifecycle list omoi-school-lessons
```

R2 の物理削除には時間差があります。Worker は作成から365日経過した版の閲覧を拒否します。削除操作では対象の内容を条件付きで空にしてから削除します。削除はリビジョンと R2 の ETag を検査し、競合時は 409 を返します。

| API | 用途 |
| --- | --- |
| `POST /api/lessons` | 名前、順序付きの問い ID（最大2048問）、編集した本文（問い600文字、場面3000文字まで）、重い内容を避ける設定を保存。リクエスト全体は192 KiBまで。`publish: true` の場合だけ公開。管理キーはこの応答だけに含む |
| `GET /api/lessons/:id` | 共有リンク `/school/?s=…` から参照。管理キーとハッシュは返さない |
| `DELETE /api/lessons/:id` | 共有セットを削除。別 ID で作った複製には影響しない |

Kids は `edition: "kids"` を指定し、公式の01〜18または自作の ID と、変更した場面（200文字まで）と問い（120文字まで）を1〜3枚の範囲で保存します。Kids Live も同じ検証を行い、本文をルームに渡します。先生用の `/school/kids/?s=k-…` と子ども用の `/school/kids/?play=c-…` は同じ R2 オブジェクトを参照します。保存キーは先生用 ID の SHA-256 から生成した子ども用 ID です。子ども用の取得では `ids` と `edits` だけを返し、削除操作は受け付けません。

既存 ID への書き込みは作成者もできません。`PUT` は 405 で拒否します。編集・複製は常に `POST` で新しい ID と管理キーを発行し、R2 への書き込みは新規キーに限定します。新規の版は `lessons/v1/` に保存します。旧形式の `lessons/v1/public/` は既存URLによる個別の閲覧と削除のみに対応します。公開一覧はありません。

書き込みには Turnstile、削除にはさらに `Authorization: Bearer` の管理キーと JSON の `revision` が必要です。R2 には管理キーの SHA-256 ハッシュだけを保存します。認証用ヘッダーや作成応答をログに出さないでください。セットはルームの3時間の無操作期限とは独立しています。

削除依頼の窓口は利用規約第15条の contact@viuk-light.org です。共有 URL は公開情報であり作成者の証明には使えません。運営側で申請理由や対象の内容を確認し、削除が適切と判断した場合のみ、該当する版のオブジェクトを R2 から削除します。管理キーの提示は求めません。削除後は該当 ID の取得が 404 になることを確認します。

ローカル検証はリポジトリのルートで `npm run dev:live` を起動し、別ターミナルで `OMOI_LESSON_LOCAL_R2=1 npm run test:e2e -- --project=chromium e2e/shared-lessons.spec.js` を実行します。Wrangler のローカル R2 とテストモードのみを使います。API の単体テストは `node --test tools/shared-lessons.test.mjs` です。

## 公開質問の利用回数

通常の対話で全員の回答が初めて表示されるとき、ルーム保存成功後に公式の公開版と質問・場面を照合します。両方が一意に一致した場合に限り、`QUESTION_REPORTS.useQuestion` で製品 ID 1、公式の質問 ID、`skipped: false` を Workspace に渡します。公開差分も照合に使います。利用者が入力した文面や回答、ルーム情報は渡しません。通信失敗時にゲームを止めたり再送したりしません。

質問単位のパス操作がないため、空の回答も公開1回に含みます。授業・Kids・ローカルの認証省略モードは除外します。利用規約と Workspace の受信機能を反映してから Worker を更新してください。

## 質問報告

`POST /api/report-question` はレート制限と Turnstile を確認してから、質問 ID、レベル、理由、補足だけを Workspace に渡します。質問文、回答、URL、端末 ID、IP アドレス、認証トークンは渡しません。報告はルームの記録とは別に Workspace で受け付け、管理者が30日間確認できます。受け付けられない場合は HTTP 503 を返します。公開 Issue を作成する処理と、そのための GitHub トークンは不要です。

デプロイ前に Workspace の D1 に `0008_question_reports.sql` を適用し、`QuestionReports` をエクスポートする Worker を先に反映します。`wrangler.jsonc` の [サービスバインディング](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) `QUESTION_REPORTS` は同じアカウントの `viuk-light-dashboard` のエントリーポイント `QuestionReports` に接続します。Omoi のルートで `node --test tools/question-report.test.mjs` を実行すると、送信内容と障害時の動作を検証できます。

## 揮発性の設計

- 入力された意見はこの DO の storage にだけ存在する
- ルームの終了時に storage 全削除 + 全接続切断
- 3時間無操作のルームはアラームで storage 全削除
- ルームごとに `RoomDO` インスタンス（`idFromName(code)`）
- 授業モードでは次の問いに進むと前のグループの会話を削除し、回答は教師のみ授業中に閲覧できる

## Omoi Kids for school

既存の Worker と `RoomDO` を使います。`POST /api/rooms` に `mode: "kids"`、カード番号の配列 `cards`（01〜18の重複しない1〜3枚）、`groupCount`（一斉進行は0、班別は2〜10の整数）を渡します。作成と初回参加には既存の Turnstile を使います。配布先は `/school/kids/?live=コード` です。先生の鍵と子どもの再接続用チケットはタブの sessionStorage に保存し、配布URLに含めません。

- 一斉進行では授業の位置だけを同期します。班別では班ごとに位置と代表番号を管理し、先生が全体または班ごとに変更できます。
- 案と集計は同じ班だけに送ります。1端末1票で、案を編集するとその案への票を取り消し、投票した端末に再投票を促します。書きかけの文はページのメモリでカードごとに管理します。代表が提出したまとめは先生と班に届き、先生が確認した文だけを全員に共有できます。
- 先生は `kids-transfer` で班と端末番号を指定し、所属を訂正できます。全カードから本人の個人案と投票を削除し、移動先で新しい番号を割り当てます。代表が移った場合は元の班で接続中の端末を優先して代表を選び直します。提出済みのまとめは元の班に残ります。
- 終了または3時間の無操作で部屋を削除します。既存の通常ルームとの互換性を保つため、公開時は Worker を先に更新してからフロントを反映します。

ローカルのテスト用 Worker をポート8787で起動した状態で、リポジトリ直下から `KIDS_LIVE=1 npm run test:e2e -- --project=chromium --workers=1 kids-live.spec.js` を実行します。状態と閲覧範囲は `node --test tools/omoi-live-room.test.mjs` でも確認できます。

## 通常の対話モード

2人以上が接続し、接続中の全員が「準備できた」を選ぶと始まります。対話の途中で接続が切れた場合は、回答の一斉公開や次の問いに進む前に、その人の再接続を最大20秒待ちます。「自分だけ退出する」を選んだ人は待ち合わせの対象からすぐに外れます。

## 授業モード

`POST /api/rooms` に `mode: "classroom"` を付けると、児童・生徒40名と教師1名のルームを作成します。作成レスポンスの教師用リンクで授業を進行し、参加者用リンクとコードを児童・生徒に配ります。再接続時は元の参加枠を使います。

生徒は授業で使う名前を入力して入室します。教師がルーム作成時に `rosterNumberRequired: true` を指定すると、入室時に1〜999の整数の名簿番号も必要になります。名簿番号は教師の画面にのみ表示され、ルームの終了時または3時間無操作後にサーバーから削除されます。

回答は教師の画面に集まります。教師は授業中に公開範囲を変更でき、「クラス全員」に切り替えた後に初めて送信された回答を公開できます。公開範囲は WebSocket の受信者ごとにサーバーで判定します。「回答を見る」は教師の画面だけで全文を表示します。現在の問いの公開済み回答は、回答の詳細から対象のクラス・投影画面またはグループへの共有表示を開始・終了できます。

教師は入室後、「授業ダッシュボード」で授業の設定、進行、提出状況を確認できます。「参加者」には名前、接続状況、提出状況が名簿番号順に表示されます。名前の変更や生徒の退室も行えます。「回答」には前の問いを含む提出済みの回答が表示され、名前や回答文で検索し、問いや公開範囲などで絞り込みできます。教師がCSVに保存すると、条件に一致する全回答が端末にダウンロードされます。

CSVの「公開範囲」は現在の問いでは保存時、前の問いでは次へ進んだ時点での設定を示します。末尾の「公開状況」では未公開、公開予定、公開済みを区別できます。クラスに公開した後で「教師のみ」に戻しても「クラスに公開済み」と記録されます。公開済みは教師の公開操作を示し、生徒が実際に読んだかどうかは記録しません。

「授業ツール」の「招待・投影」から投影画面を開くか、投影用リンクをコピーして別の端末に渡せます。投影画面には現在の問い、場面、クラスに公開済みの回答が表示されます。表示専用の接続なので参加枠を使いません。授業終了時は問いと回答が消え、終了画面に切り替わります。教師は終了画面から授業の準備へ戻れます。

教師の授業メモは問いごとに現在のタブに一時保存されます。授業中と終了画面で、書いたメモをまとめてコピーできます。

ロビーで「クラス全体で回答を集める」か「グループで話し合う」を選びます。「全員の提出を待ってから締め切る」は授業中も切り替えられます。入室済みの生徒が対象で、「書かずに済ませる」も提出に含みます。教師は未提出者と提出済みの回答を確認できます。

グループ討議では教師が2〜10のグループを設定し、それぞれの6文字のコードを生徒に伝えます。生徒は授業ルーム内でコードを入力します。授業開始後も未参加の生徒はコードで参加でき、入室済みのグループは再接続時に引き継がれます。

教師が回答を締め切ると、生徒は所属グループの回答を見ながらメッセージを送れます。教師は「グループの会話」で各グループを確認し、選択中のグループにメッセージを送れます。サーバーは教師に全グループのメッセージを配信し、生徒には教師からの投稿を含め、所属グループのメッセージを配信します。表示する会話はグループごと・問いごとに直近100件です。

## ローカル開発

```sh
npm run dev:live
# http://localhost:8787/
```

起動後に `BASE=http://localhost:8787 node omoi-live/flow-test.mjs` で、通常の対話と授業の WebSocket フローを検証できます。

リポジトリのルートで実行します。開発用の `.dev.vars` がなければ作成し、Worker がテストモードで起動した場合は、ルーム作成と入室時の外部 Turnstile の読み込みを省略します。

`wrangler dev` と `wrangler deploy` は本流の質問・ふりがなデータと `データ/質問/workspace.json` の公開差分から `public/reading-assets/` を生成します。質問文と状況説明の組み合わせで読みを照合します。文面を変えた場合は原本を使っているルーム用の読みも残します。同じ文面で読みを修正した場合は公開差分を優先します。

本流 Omoi からローカルのルームサーバーを使って確認するときは、
`npm run dev:live` を起動してから Live Server(5501等)で開く。
localhost / 127.0.0.1 から開いた場合は自動的に http://127.0.0.1:8787 を使うため、
localStorage の設定は不要。本番URLを使いたい場合は `omoiLiveOrigin` を上書きする。

## デプロイ

```sh
npx wrangler deploy
```

デプロイ後、表示される `*.workers.dev` のURLを本流の `スクリプト/live-room.js` の
`DEFAULT_ORIGIN` に設定する。DNS移行後は `live.omoi.viuk-light.org` を Custom Domain として追加。

## Turnstile（abuse対策）

- サイトキーは `スクリプト/live-room.js` の `TURNSTILE_SITEKEY` に設定済み。
- シークレットは Worker の環境変数 `TURNSTILE_SECRET` で管理します。
  - ローカルで実トークンを検証する場合は `omoi-live/.dev.vars` に `TURNSTILE_SECRET=...` を作成（gitignore 済み）。
  - 本番は `cd omoi-live && npx wrangler secret put TURNSTILE_SECRET` で設定。**未設定だとルーム作成・入室は fail-closed（403 / エラー）になります。**
- ローカル開発と `flow-test.mjs` だけ、`.dev.vars` に `OMOI_LIVE_LOCAL_TEST_BYPASS=1` を設定して検証とレート制限を明示的にスキップします（`cp .dev.vars.example .dev.vars`）。**本番にこのフラグを設定しないでください。**

## ルーム作成のレート制限

`POST /api/rooms` は専用 Durable Object `RateLimiterDO` の固定窓カウンタで制限します（窓は10分）。学校などの共有IPで誤制限しないよう、2段階に分けています。

| キー | 上限 | 目的 |
| --- | --- | --- |
| 端末ID（`localStorage` の `omoiLiveClientId`） | 10分/20回 | 同じ端末からの連投を止める |
| IP（`CF-Connecting-IP`） | 10分/120回 | 端末IDを変えてもIP全体で安全網を掛ける |
| IPのみ（端末IDを送らない古いクライアント） | 10分/30回 | フォールバック |

超過すると `429` と `Retry-After` を返します。どれか1つでも超過した場合、そのリクエストでは**どのカウンタも消費しません**。`OMOI_LIVE_LOCAL_TEST_BYPASS=1` のときだけ制限をスキップします。上限を変える場合は `src/rate-limit.js` の `ROOM_CREATE_CLIENT_LIMIT` / `ROOM_CREATE_IP_LIMIT` / `ROOM_CREATE_LIMIT` / `ROOM_CREATE_WINDOW_MS` を編集して再デプロイしてください。

## ヘルスチェックと本番設定の確認

```sh
node omoi-live/health-check.mjs
# または BASE=<本番URL> node omoi-live/health-check.mjs
```

`GET /api/health` は `turnstileConfigured` / `testMode` / `rateLimiterOk` を返します。3つとも良好でなければ HTTP 503 です。`.github/workflows/live-health.yml` が10分ごとに本番を叩き、失敗すると GitHub に通知します（schedule はデフォルトブランチでだけ動くため、Beta では手動実行 `workflow_dispatch` を使ってください）。

`GET /api/health/lessons` は v3.1 の公開後、授業ストレージへの到達性だけを確認します。リクエストごとに R2 の固定キー（授業データの保存先とは別）を1回 HEAD し、応答できれば HTTP 200 / `{"ok":true,"storage":true}`、バインディング未設定・通信エラーなら HTTP 503 を返します。キーや授業を事前に作る必要はありません。授業の一覧・本文は取得せず、書き込み・削除も行いません。正常応答は保存・復元の動作保証ではありません。公開エンドポイントなので、監視以外のアクセスも含めて R2 のリクエストが発生し得ます。

本番の Variables and Secrets（ダッシュボード）は次を確認してください。

- `TURNSTILE_SECRET` があること（`npx wrangler secret list` でも名前を確認可）
- `OMOI_LIVE_LOCAL_TEST_BYPASS` が**無い**こと。設定されていると Bot 対策とレート制限の両方が止まり、ヘルスチェックも 503 になります

`public/room.js` は、ニックネームと意見をエスケープして描画します。ふりがな付きのテキストは DOM のテキストノードと `ruby` 要素で組み立てます。`theme.js` は `npm run sync-theme` で本流からコピーされるため、ここに直接コメントを入れず、同期チェック（CI）に任せてください。

## CI デプロイ（GitHub Actions）

`.github/workflows/deploy-live.yml` が `main` への push（Omoi Live、テーマ、質問原本、ふりがな、公開差分やその読み込み処理が変わったとき）と手動実行でデプロイします。この端末の OAuth は不要です。

事前設定（リポジトリの Settings → Secrets and variables → Actions）:

- `CLOUDFLARE_API_TOKEN`: Cloudflare の Account API Tokens で作成した Custom token
  - 権限: Account → **Workers Scripts: Edit**、Account → **Durable Objects: Edit**、Account → **Account Settings: Read**
  - Account Resources はこのアカウントだけに制限（可能なら Worker `omoi-live` だけにスコープ）
  - 有効期限は短めに設定し、漏れたら即 revoke
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare ダッシュボードの URL 末尾、または `npx wrangler whoami` で確認できるアカウントID

`TURNSTILE_SECRET` は Cloudflare Worker 側の secret に既に設定済みで、deploy では維持されます。GitHub 側に重複して登録する必要はありません（むしろ `OMOI_LIVE_LOCAL_TEST_BYPASS` は GitHub にも Cloudflare にも置かないでください）。

確認方法:

1. Actions タブで `Deploy Omoi Live` を手動実行（`workflow_dispatch`）
2. `Deploy Worker` と `Health check`（`HEALTH OK`）が成功していること
3. `npx wrangler deployments list` またはダッシュボードの Deployments に新しい version が出ていること

デプロイは `sync-theme` → `wrangler deploy` → ヘルスチェックの順です。ヘルスチェックが失敗したら workflow は失敗します。

## 障害対応（runbook）

| 症状 | 確認 | 対応 |
| --- | --- | --- |
| ルーム作成・入室が全部拒否される | `node omoi-live/health-check.mjs` が 503 で `turnstileConfigured:false` | `cd omoi-live && npx wrangler secret put TURNSTILE_SECRET` で再設定し、再度 `HEALTH OK` を確認 |
| 同じく拒否されるが `testMode:true` | ダッシュボード／GitHub に `OMOI_LIVE_LOCAL_TEST_BYPASS` が設定されている | その変数を削除して再デプロイ。ヘルスチェックが 200 に戻ることを確認 |
| `429` が大量に出る | クライアントが `omoiLiveClientId` を送っているか／IP 安全網に達していないか | 端末側の localStorage を確認。想定内の利用なら上限を引き上げて再デプロイ |
| `503 {"error":"rate limiter unavailable"}` | DO バインディングまたはデプロイ状態 | `npx wrangler tail` でログを確認し、必要なら再デプロイ |
| デプロイ後に不具合が出た | `npx wrangler deployments list` で直前の version id を控える | `npx wrangler rollback <version-id>` で切り戻し、その後ヘルスチェック |

**Worker を `wrangler delete` すると secret も消えます。** 再作成時は `npm run deploy` の後に必ず `wrangler secret put TURNSTILE_SECRET` を実行してください（CI デプロイは secret を復元しません）。
