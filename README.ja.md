# gchat-reader（日本語）

この文書は [英語の README](README.md) の翻訳です。内容が食い違うときは英語版が正です。

Google Chat を Claude Code から **読むだけ** の道具です。MCP サーバー（読む・要約する・返信の下書きを手元のファイルに作る）と、Claude を使わずに回る見張り（新着をファイルにためる）、変化があったときだけ Claude を起こす仕組みでできています。Chat には投稿しません。Windows と macOS で動きます（Linux は可能な範囲で対応）。コードとメッセージは英語です。

- **Chat に書き込むコードはありません。** 送信・入力欄への書き込み・未読に戻す・投稿の削除は入っていません。下書きは手元の `data/drafts/` の Markdown だけです。
- 公式の Chat API は使いません。専用のブラウザ（Edge か Chrome、画面なし）で chat.google.com を開き、画面から読み取ります。API の設定や管理者の許可が要らない代わりに、Google が画面を変えると直しが要ります。

## 注意事項

- gchat-reader は Google Chat のウェブ画面を自動で操作します。**Google とは関係がなく、Google の承認も受けていません。** 使う前に所属組織の方針を確かめてください。
- **読むだけの設計です。** 書き込みを加える変更は受け付けません。
- **スペースやスレッドを開くと、Chat 上で既読になります。** 自分のブラウザで開いたときと同じです。
- プライバシー：すべて手元の PC の中で完結します。利用状況の送信（テレメトリ）はありません。読んだ内容は手元の `data/` にだけ保存されます。想定する脅威は [SECURITY.md](SECURITY.md) を見てください。

ほかの道具との連携（Teams、Slack、Jira、GitHub、GitLab、Gmail、確認待ちを挟む投稿）はこのプロジェクトでは扱いません。別に公開する兄弟プロジェクト ses-tools の担当です。

## 中身

- `mcp-server.js`：Claude Code 用の MCP サーバー。会話の一覧（未読の印つき）、スペースとスレッドの読み取り、下書きの保存・一覧・コピー。
- `daemon.js`：読み取り用の常駐プロセス（127.0.0.1 のみ、署名つきの要求だけに答える）。ブラウザを 1 つ開いたままにするので、2 回目からは数秒で読めます。最後の要求から 2 時間で終わります。
- `cli.js`：コマンドラインから読む。常駐プロセスの確認と停止も。
- `watch.js`：設定したスペースの新着（スレッドの返信を含む）を `data/inbox/YYYY-MM-DD.md` に追記。トークン・パスワード・鍵は伏せ字にします。
- `patrol.js`：1 回分の見回り。watch.js を動かし、失敗したら原因を分けて 1 回だけ立て直します。3 回続けて失敗したとき、秘密情報らしき投稿があったとき、「自分の投稿が 24 時間見えない」（読めていない恐れ）ときに inbox へ警告を書きます。
- `patrol-loop.js`：patrol.js を N 分ごとに動かすだけ（Claude は呼びません）。
- `monitor-events.js`：inbox を見張り、対応が要るときだけ 1 行出します。Claude Code の Monitor で動かすと、その 1 行でセッションが起きます。
- `claude/skills/gchat/SKILL.md`：Claude Code のスキルの例（`/gchat`：未読の確認、要約、下書き）。

## なぜ「変化のときだけ起こす」のか

Claude を cron や `/loop` で 10 分ごとに起こすと、起きるたびにそれまでの長い会話を読み直します。新着が 1 件も無くても、その読み直しの費用がかかり続けます。実際に、作業をしていない日にも利用料が積み上がり、見張りが読めていないまま空回りしていたこともありました。

そこで役目を 2 つに分けています。

1. **見張りはスクリプトだけで回す**：`patrol-loop.js`、またはタスクスケジューラ・launchd・cron で `patrol.js`。Claude は使いません。
2. **Claude は変化のときだけ起きる**：`monitor-events.js` を Claude Code の Monitor で動かします。`NEW`・`COMMAND`・`⚠` の行が出たときだけ Claude が動きます。

## 入れ方

Node.js 20 以上と、Edge か Chrome が要ります。選んだブラウザが入っていなければもう一方を使い、その旨を表示します。

macOS と Linux：

```sh
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm ci
cp config.example.json config.json   # 自分の値に書き換える（「設定」を参照）
node login.js                         # ブラウザが開くので Google アカウントでログイン（切れたときも）
node cli.js list                      # 読めるか確かめる
```

Windows（PowerShell）：

```powershell
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm ci
copy config.example.json config.json
node login.js
node cli.js list
```

Edge の入っていない Mac では、`config.json` に `"browser": "chrome"` と書く（または `export GCHAT_BROWSER=chrome`）と切り替えの表示が出なくなります。会社の条件付きアクセスで Google にログインできるブラウザが 1 つに限られている場合は、そちらを選んでください。

ログイン状態は、このフォルダの外にある専用のブラウザのプロファイルに保存されます。消すとログアウトと同じです。

- Windows：`%LOCALAPPDATA%\gchat-reader-<browser>`
- macOS：`~/Library/Application Support/gchat-reader-<browser>`（バージョン 1.0.0 で作った `~/.local/share/gchat-reader-<browser>` があれば、そちらを使い続けます）
- Linux：`~/.local/share/gchat-reader-<browser>`

常駐プロセスの鍵のファイルとログは、その隣の `gchat-reader` にあります（例：`~/Library/Application Support/gchat-reader/daemon.log`）。

### Claude Code への登録

```sh
claude mcp add gchat -s user -- node "/path/to/gchat-reader/mcp-server.js"
```

Windows では Windows のパスを書きます（例：`node "C:\path\to\gchat-reader\mcp-server.js"`）。

スキルを使うときは `claude/skills/gchat/` を `~/.claude/skills/gchat/` にコピーします。Claude Code で `/gchat` と打つと未読を確認します。

MCP のツール：

- `gchat_list_conversations`：最近の会話（スペース、DM、スレッド）。🔴 は未読。
- `gchat_read_space`：スペースや DM の最近のトピック。返信の数とトピック ID つき。
- `gchat_read_thread`：スレッドの最初の投稿と、すべての返信。
- `gchat_save_draft`：下書きを `data/drafts/` に保存（Chat では何も起きません）。
- `gchat_list_drafts`：下書きの一覧。
- `gchat_copy_draft`：下書きをクリップボードに入れ、宛先をふだんのブラウザで開きます。貼り付けて送るのは人です。

### コマンドライン

```sh
node cli.js list
node cli.js space <space/ID または URL> [トピック数]
node cli.js thread <スレッドの URL>
node cli.js status   # 常駐プロセスは動いているか
node cli.js stop     # 常駐プロセスと画面なしのブラウザを止める
```

コマンドが終わっても常駐プロセスは残り、次の読み取りが速くなります。最後の要求から 2 時間（`GCHAT_IDLE_MIN`）で自分で終わるか、`node cli.js stop` で止まります。

## 見張りの使い方

```sh
node watch.js --baseline                      # 初回だけ：いま見えている分を既読として記録（inbox には書かない）
node watch.js --dry-run                       # 試し：読むだけで何も書かない
node patrol-loop.js --every 10 --hours 9-22   # 9 時から 22 時まで 10 分ごとに見回る（Claude は使わない）
```

ループを止めるには `data/state/patrol-loop.stop` を作るか、プロセスを止めます。タスクスケジューラ（Windows）・launchd（macOS）・cron で `patrol.js` を動かす方法は [docs/scheduling.md](docs/scheduling.md) にあります。

Claude Code のセッションでは、たとえばこう頼みます。

> `node monitor-events.js` を Monitor で動かして。行が出たら中身を確かめて教えて。

出る行は 3 種類です。

- `⚠ | ...`：秘密情報らしき投稿、見回りの 3 回連続の失敗、読めていない恐れ。
- `COMMAND | <スペース> <時刻> | <本文>`：役割が `command` のスペースに自分が投稿した（`botPrefix` で始まる投稿は除く）。
- `NEW | <スペース> | <時刻> <送信者> | <本文>`：役割が `watch` のスペースにほかの人が投稿した（スレッドの返信を含む）。

## 設定（config.json）

- `selfNames`：自分の表示名。別の端末からの投稿には「You」が出ないので、名前でも自分の投稿を見分けます。
- `botPrefix`：Claude（や自作の道具）が投稿するときの先頭の印。command のスペースでは、これで始まる投稿を指示として扱いません。
- `browser`：`edge`（既定）か `chrome`。入っていなければもう一方を使います。
- `profileDir`：ブラウザのプロファイルの場所（空なら既定。上を参照）。
- `dataDir`：inbox・状態・ログ・下書きの場所（既定は `data`）。
- `recycle`：常駐プロセスが読み取り用のタブを開き直す条件。`{ "heapMb": 400, "reads": 300, "minutes": 360 }`（0 でその条件を使わない）。「長時間の運用とメモリ」を参照。
- `blindHours`：自分の投稿がこの時間見えなければ「読めていない恐れ」と警告します（既定 24）。
- `spaces[]`：見張るスペース。`name`（inbox に出る名前）、`space`（`space/...`、Chat の URL の `/chat/` の後ろ）、`topics`（読むトピック数）、`role`（`command` か `watch`）。

環境変数：`GCHAT_CONFIG`（設定ファイル）、`GCHAT_HOME`（dataDir）、`GCHAT_PROFILE`、`GCHAT_BROWSER`、`GCHAT_BROWSER_PATH`、`GCHAT_PORT`（既定 47821）、`GCHAT_IDLE_MIN`（既定 120）、`GCHAT_RECYCLE_HEAP_MB`（既定 400）、`GCHAT_RECYCLE_READS`（既定 300）、`GCHAT_RECYCLE_MIN`（既定 360）。

## 長時間の運用とメモリ

常駐プロセスは画面なしのブラウザで Chat のタブを 1 枚だけ開き、スペースの移動はそのタブの中で行います（再読み込みなら 10 秒かかるところが 1〜2 秒）。常駐プロセスが終わるのは `GCHAT_IDLE_MIN` のあいだ要求がなかったときだけなので、見張りを 10 分ごとに回していると、常駐プロセスもタブも何日も開いたままになります。Google Chat のような大きな Web アプリは長く開くほど、ブラウザの描画プロセス側（Node ではない）でメモリが増えていくため、常駐プロセスはときどきタブを開き直します。

- 読み取りのたびに、その前にタブの JavaScript ヒープ（`page.metrics()`）を測ります。`GCHAT_RECYCLE_HEAP_MB`（既定 400 MB）に達したら新しいタブを開き、古いタブを閉じます。開いたばかりの Chat のタブは約 110〜130 MB でした。
- JS ヒープに表れない増え方（DOM、画像、キャッシュ）への備えとして、`GCHAT_RECYCLE_READS` 回（既定 300）読んだとき、または `GCHAT_RECYCLE_MIN` 分（既定 360）経ったときにも開き直します。`0` にするとその条件は使いません。config.json の `recycle` でも同じ値を指定できます。
- タブを開き直してもログアウトしません。ログインはブラウザのプロファイルにあり、新しいタブも同じものを使うからです。代わりに、次の読み取りが 1 回だけ全体の読み込み（約 10 秒）になります。
- `node cli.js status` で、タブの直近の JS ヒープ・読み取り回数・開いてからの時間・開き直した回数が見られます。開き直すたびに、理由が `daemon.log` に残ります。

見張りの状態も上限つきです。`seen.json` はメッセージ ID を直近 2000 件、返信数はスペースごとに `max(200, 5 × topics)` 件まで（直近の読み取りで見えたトピックを優先）しか持ちません。`monitor-events.js` は、`### ` の見出しのない書きかけの末尾を 20 秒で捨てます。

## 開発

```sh
npm test               # 単体テストとオフラインのフィクスチャのテスト（ログイン不要）
npm run test:coverage
npm run check          # すべてのファイルに node --check
```

フィクスチャのテストは、Chat の画面を模した合成の HTML を、ネットワークを止めた画面なしのブラウザで読みます。Google が画面を変えたとき、黙って空を読むのではなくテストの失敗として分かります。実際のログインを使う通しのテストは `GCHAT_E2E=1` のときだけ動きます。[CONTRIBUTING.md](CONTRIBUTING.md) を見てください。

## 注意と制限

- スペースやスレッドを開くと、Chat 上で既読になります（自分で開いたときと同じ）。
- 画面の構造（`jsname` や `data-*` 属性）に頼っています。Google が画面を変えたら `lib/scrape.js` の直しが要ります。見張りが「nothing new」を出し続けるときは、まず `node cli.js space <ID>` で読めるか確かめてください（patrol.js の「自分の投稿が見えない」警告はそのためです）。
- 返信の数（「N replies」「Last Reply」）は、Chat の表示言語が英語である前提で読み取ります。
- patrol.js が立て直すときに止めるのは、この道具専用のプロファイルを使う画面なしのブラウザだけです。ふだんのブラウザには触れません。
- 見張りは、自分のアカウントで読める内容を手元のファイルに保存します。所属組織や取引先の決まり（社外に持ち出さない等）を守るのは利用者の責任です。`data/` はコミットしないでください（`.gitignore` 済み）。

## このプロジェクトについて

gchat-reader は、AICU が自社の Google Workspace の運用（共有の受付窓口まわりの Chat スペースを追いかける等）のために作った汎用の道具です。特定の組織の設定・名前・データは含みません。`config.example.json` は仮の値で、読んだ内容はすべて手元の `data/` に残ります。

- 変更履歴：[CHANGELOG.md](CHANGELOG.md)
- セキュリティの方針と想定する脅威：[SECURITY.md](SECURITY.md)
- 参加のしかた：[CONTRIBUTING.md](CONTRIBUTING.md) と [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 点検結果：[docs/DS-930-review.md](docs/DS-930-review.md)

同じ作者による Google Workspace の自動化の公開物：https://github.com/kaitas

## ライセンス

MIT License. Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.)
