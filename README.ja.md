# gchat-reader（日本語）

Google Chat を Claude Code から **読むだけ** の道具です。MCP サーバー（読む・要約する・返信の下書きを手元のファイルに作る）と、Claude を使わずに回る見張り（新着をファイルにためる）、変化があったときだけ Claude を起こす仕組みでできています。コードとメッセージは英語です。

[English README](README.md)

- **Chat に書き込むコードはありません。** 送信・入力欄への書き込み・未読に戻す・投稿の削除は入っていません。下書きは手元の `data/drafts/` の Markdown だけです。
- 公式の Chat API は使いません。専用のブラウザ（Edge か Chrome、画面なし）で chat.google.com を開き、画面から読み取ります。API の設定や管理者の許可が要らない代わりに、Google が画面を変えると直しが要ります。

## なぜ「変化のときだけ起こす」のか

Claude を cron や `/loop` で 10 分ごとに起こすと、起きるたびにそれまでの長い会話を読み直します。新着が 1 件も無くても、その読み直しの費用がかかり続けます。実際に、作業をしていない日にも利用料が積み上がり、見張りが読めていないまま空回りしていたこともありました。

そこで役目を 2 つに分けています。

1. **見張りはスクリプトだけで回す**：`patrol-loop.js`（またはタスクスケジューラ・cron で `patrol.js`）。Claude は使いません。
2. **Claude は変化のときだけ起きる**：`monitor-events.js` を Claude Code の Monitor で動かします。`NEW`・`COMMAND`・`⚠` の行が出たときだけ Claude が動きます。

## 入れ方

Node.js 18 以上と、Edge（または Chrome）が要ります。

```sh
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm install
cp config.example.json config.json   # 自分の値に書き換える
node login.js                         # ブラウザが開くので Google アカウントでログイン（切れたときも）
node cli.js list                      # 読めるか確かめる
claude mcp add gchat -s user -- node "/path/to/gchat-reader/mcp-server.js"
```

スキルを使うなら、`claude/skills/gchat/` を `~/.claude/skills/gchat/` に写し、Claude Code で `/gchat` と打ちます。

## 見張り

```sh
node watch.js --baseline                      # 初回だけ：いまあるものを「見た」として記録
node watch.js --dry-run                       # 試し：読むだけ。何も書かない
node patrol-loop.js --every 10 --hours 9-22   # 9〜22 時のあいだ 10 分ごとに見回る（Claude なし）
```

Claude Code のセッションでは「`node monitor-events.js` を Monitor で動かして。1 行出たら確かめて知らせて」と頼みます。出る行は次の 3 種類です。

| 行 | いつ |
|---|---|
| `⚠ \| ...` | 秘密の疑い・見回りの連続 3 回の失敗・読み取りが壊れた疑い |
| `COMMAND \| ...` | role が `command` のスペースに、自分が書いたとき（`botPrefix` で始まる投稿は除く） |
| `NEW \| ...` | role が `watch` のスペースに、自分以外が書いたとき（スレッドの返信も） |

設定の項目・MCP のツール・注意と限りは、[README.md](README.md) を見てください。

## このリポジトリについて

gchat-reader は、AICU が自社の Google Workspace の運用（共有の受付箱まわりの Chat スペースを追いかける用途など）のために書いた汎用の道具です。特定の組織の設定・名前・データは含みません。`config.example.json` は仮の値で、読んだ内容は手元の `data/` にだけ残ります。

同じ作者の Google Workspace 自動化の公開リポジトリ: https://github.com/kaitas

## ライセンス

MIT License. Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.)

