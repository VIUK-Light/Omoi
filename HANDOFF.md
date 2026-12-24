# 引き継ぎ資料：Omoi / Omoi for Series 特集ページの作り直し

2026-12-24 時点。この資料だけで続きができるように書いています。

## 1. 今の状態

| | Omoi | Omoi for Series |
|---|---|---|
| リポジトリ | `VIUK-Light/Omoi` | `VIUK-Light/Omoi-for-Series` |
| PR | https://github.com/VIUK-Light/Omoi/pull/61 | https://github.com/VIUK-Light/Omoi-for-Series/pull/25 |
| ブランチ | `claude/feature-pages-redesign` → `main` | 同じ |
| 最新コミット | `b2d4c7c` | `e6b425e` |

- コードはすべてpush済みです。未保存の変更はありません。
- どちらのPRも未マージで、`main` との衝突はありません。公開サイトはマージするまで変わりません。
- この資料は `claude/feature-pages-handoff` ブランチにだけ置いています。PRには入っていません。

### CI（資料作成時点、最新コミット）

- Omoi：`b2d4c7c` をpushした直後で、CIはこれから。1つ前の `f384d8a` は `verify`、2つの `test`、CodeQLがすべて成功。
- Series：`e6b425e` をpushした直後で、CIはこれから。1つ前の `6976451` はCodeQLが成功、2つの `test` は結果を確認していない。

## 2. ユーザーの指示

後から出た、優先する指示：

- 「まずOmoiやOmoi forシリーズのUIは絶対にいじらない」
- Seriesのトップ下に「恋人への質問20選」「2〜6人のゲーム3選」「自分を知る質問20選」を表示するのは禁止。
- Omoiのトップの「社会問題の問い20選」「哲学対話の問い20選」「道徳の授業案」も同じく外す。

最初の依頼にある条件：

- 本編のゲーム動作を壊さない。Omoi Liveの通信処理を不用意に変更しない。
- 招待リンクの互換性と、回答の保存方針を維持する。
- 質問本文の意味を変更しない。既存URLを変更しない。
- 既存テストを弱めて通過させない。不要な外部ライブラリを追加しない。
- 架空のゲーム画面を作らない。政治的・社会的な立場を一方的に誘導しない。
- 320 / 390 / 430 / 768 / 1440px の明暗を実ブラウザで確認する。

## 3. 変更した内容

本編への変更は、両方の `index.html` から特集リンクを消したことだけです。途中で加えたトップの特集欄と `/us/?game=` は取り消し済みです。

**Omoi**
- `topics/social-issues/`、`topics/philosophy/`、`education/` の `index.html`
- `スタイル/topics.css`、`スタイル/education.css`、`スクリプト/topics.js`、`画像/特集/*.webp`（実際の画面。名前と回答は例）
- `reading.css` は削除

**Omoi for Series**
- `couples/questions/`、`self-care/questions/`、`us/party-games/` の `index.html` と各CSS
- `shared/reading.css`、`shared/question-reader.mjs`（1問ずつ引く処理）
- `us/party-games/try.mjs`（本編のゲーム処理を使った1回分のお試し）、`screens/*.webp`（実際の画面）
- ルートの `reading.css` は削除

**両方**
- `tools/sync-reading.mjs` が質問データからHTMLの一覧を書き出します。一覧は手で直さず、`node tools/sync-reading.mjs --write` を使います。引数なしだとずれの確認だけをします。
- テストは `e2e/topics.spec.js`（Omoi）と `e2e/reading-pages.spec.js`（Series）です。トップに特集リンクがないことも確かめています。

## 4. 確認の結果

- unit test：Omoi 121件、Series 195件がすべて成功（最後の修正後に実行）。
- e2eの全件実行は、最後の修正より前に行いました。
  - Omoi：129件中128件が成功。`e2e/database-print.spec.js:360` は、作業環境では変更前のコードでも失敗しました。
  - Series：177件中175件が成功。1件は追加したテストの不備で、修正済み。もう1件の `e2e/adults-online.spec.js:276` は時間切れで、再実行では成功しました。
- 最後の修正後のe2eは一部だけです。Omoiは特集とトップの11件、Seriesは特集・トップ・共有メタ情報の29件で、すべて成功しました。`e6b425e` のあとは、Seriesの特集の9件とunit testを再実行して成功しています。`b2d4c7c` のあとは、Omoiの特集の12件、unit test、SEOの検証を再実行して成功しています。
- 未確認：実機のSafari / iOS、スクリーンリーダーでの操作。

## 5. 自動レビューの指摘

**Series PR（Cursor Bugbot）**

| 指摘 | 調べた結果 |
|---|---|
| ダーク表示で背景が白いまま | 誤検知。3ページとも `body` の背景は `rgb(11, 13, 16)`、文字は `rgb(240, 240, 238)` |
| ダーク表示で質問カードが明るいまま | 誤検知。明るい背景に明るい文字が重なる箇所はなし |
| `/us/?game=` が再読み込みで効かない | 該当する機能は取り消し済みで、今のPRにはない |

GitHub上では返信も解決済みの操作もしていません。

CodeRabbitの指摘1件（Self-Careで一覧から選んだ問いがURLに残り、「選んだ問いも記録しません」と食い違う）は正しく、`e6b425e` で修正してテストを追加しました。

**未修正（Low）**：Self-Careを `#q-…` 付きのURLで開いてから一覧で別の問いを選ぶと、最初の `#q-…` がURLに残ったままになります。選んだ問いは記録されません。直すなら `shared/question-reader.mjs` の `if (!quiet) history.replaceState(null, '', link.hash);` を `history.replaceState(null, '', quiet ? location.pathname + location.search : link.hash);` にして、テストを足します。

**Omoi PR（Cursor BugbotとCodeRabbit、どれも軽微）**：正しい指摘だったので `b2d4c7c` ですべて直し、画面の動きにはテストを追加しました。

- URLと同じ問いのリンクを押し直しても、その問いに戻らない
- 一覧から選んだ問いが「別の問いを引く」でもう一度出る
- 共有に失敗したとき、別の問いを指すアドレスを案内する
- ダーク表示から印刷すると、黒板の問いが読めないことがある
- 最初の1問の分野名と「さらに問う」の文、4バイト文字の扱いが `tools/sync-reading.mjs` で漏れている

## 6. 残っていること

1. 両PRの最新コミットのCIの結果を確認する。失敗があれば原因を調べる。
2. マージはユーザーが判断する（まだ頼まれていない）。
3. マージして公開されたら、両方のトップから特集リンクが消えたことと、特集6ページの表示を確認する。

トップからのリンクがなくなるため、特集ページへの入口は検索、`sitemap.xml`、特集同士のリンクになります。検索での見つかりやすさが下がる可能性は、ユーザーに伝えてあります。

## 7. 動かし方

Omoi：

```bash
node --test tools/*.test.mjs
```

```bash
node tools/verify-seo.mjs
```

Omoi for Series：

```bash
npm test
```

```bash
npm run verify:data
```

両方（e2e）：

```bash
npx playwright test --trace off
```

手元で表示する場合は、Omoiは `python3 tools/serve.py 4173`、Seriesは `node e2e/static-server.mjs 4174` です。
