# Omoi Live

Omoi の対話モード（各自のスマホで意見を書いて一斉に見る）のルーム同期サーバー。
Cloudflare Workers + Durable Objects で動く。UI は `public/`、API と WebSocket は `src/`。

## 揮発性の設計

- 入力された意見はこの DO の storage にだけ存在する
- ホストの「ここで終える」で storage 全削除 + 全接続切断
- 3時間無操作のルームはアラームで storage 全削除
- ルームごとに `RoomDO` インスタンス（`idFromName(code)`）

## ローカル開発

```sh
npx wrangler dev
# http://localhost:8787/
```

本流 Omoi からローカルのルームサーバーを使って確認するときは、
`npx wrangler dev --port 8787` を起動してから Live Server(5501等)で開く。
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
  - ローカルで検証したい場合は `omoi-live/.dev.vars` に `TURNSTILE_SECRET=...` を作成（gitignore 推奨）。
  - 本番は `cd omoi-live && npx wrangler secret put TURNSTILE_SECRET` で設定。
- シークレットが未設定の場合は検証をスキップします（開発・flow-test 用）。
