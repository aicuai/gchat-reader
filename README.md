# gchat-reader

Read-only Google Chat reader for Claude Code: an MCP server, plus a script-only watcher that wakes Claude **only when something changes**. It never posts to Chat. Runs on Windows and macOS (Linux best-effort).

[日本語の README](README.ja.md) (translation; this English README is authoritative)

- **There is no code that writes to Chat.** No sending, no typing into the compose box, no mark-as-unread, no deleting. Drafts are local Markdown files in `data/drafts/` only.
- It does not use the official Chat API. A dedicated browser (Edge or Chrome, headless) opens chat.google.com and reads the page. No API setup or admin approval is needed; the trade-off is that a Google UI change may require fixing the selectors.

## Disclaimer

- gchat-reader automates the Google Chat web UI. It is **not affiliated with or endorsed by Google**. Check your organization's policy before using it.
- It is **read-only by design**, and pull requests that add writing will not be accepted.
- **Opening a space or thread marks it as read** in Chat, as it would in your own browser.
- Privacy: everything stays on your machine. There is no telemetry. What it reads is stored only in your local `data/` folder. See [SECURITY.md](SECURITY.md) for the threat model.

Integrations with other tools (Teams, Slack, Jira, GitHub, GitLab, Gmail, posting with a review hold) are out of scope here. They belong to the sibling project ses-tools, which will be published separately.

## What's inside

- `mcp-server.js`: MCP server for Claude Code. Lists conversations (with unread marks), reads spaces and threads, saves, lists and copies drafts.
- `daemon.js`: reader daemon (127.0.0.1 only, signed requests). Keeps one browser running, so later reads take seconds. Exits 2 hours after the last request.
- `cli.js`: read from the command line, and check or stop the daemon.
- `watch.js`: appends new messages (including thread replies) of the configured spaces to `data/inbox/YYYY-MM-DD.md`. Masks secrets (tokens, passwords, keys).
- `patrol.js`: one patrol. Runs watch.js, classifies failures and recovers once. Writes alerts to the inbox for 3 failures in a row, possible secrets, and "my own posts not seen for 24 h" (reading is probably broken).
- `patrol-loop.js`: runs patrol.js every N minutes (never calls Claude).
- `monitor-events.js`: watches the inbox and prints one line only when something needs attention. Run it with the Claude Code Monitor tool, and that line wakes the session.
- `claude/skills/gchat/SKILL.md`: sample Claude Code skill (`/gchat`: check unread, summarize, draft).

## Why "wake Claude only on change"

If you wake Claude every 10 minutes with cron or `/loop`, it re-reads the whole (long) conversation each time. You pay for that re-reading even when nothing is new. In practice, usage kept piling up on days with no work at all, and the watcher was silently not reading anything while Claude kept polling it.

So the work is split in two:

1. **Watching runs on scripts only**: `patrol-loop.js`, or `patrol.js` from Task Scheduler, launchd or cron. No Claude.
2. **Claude wakes only on change**: run `monitor-events.js` with the Claude Code Monitor tool. It prints a line only for NEW / COMMAND / ⚠, and only then does Claude work.

```
[Google Chat] <-read only- daemon.js <- watch.js <- patrol.js <- patrol-loop.js (every N min, no Claude)
                                          |
                                          +-> data/inbox/YYYY-MM-DD.md (append)
                                                    |
                                    monitor-events.js (reads only the appended part every 5 s, no Claude)
                                                    |  one line, only on change
                                                    v
                                         Claude Code session (woken by Monitor)
```

## Install

Requires Node.js 20 or later and Edge or Chrome. If the browser you choose is not installed, the other one is used and a note says so.

macOS and Linux:

```sh
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm ci
cp config.example.json config.json   # edit it (see "Configuration")
node login.js                         # a browser opens; sign in with your Google account (again when it expires)
node cli.js list                      # check that reading works
```

Windows (PowerShell):

```powershell
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm ci
copy config.example.json config.json
node login.js
node cli.js list
```

On a Mac without Edge, set `"browser": "chrome"` in `config.json` (or `export GCHAT_BROWSER=chrome`) to skip the fallback note. Some corporate conditional-access policies allow Google sign-in from only one browser; choose that one.

The login session is stored in a dedicated browser profile outside this folder. Deleting it is the same as logging out:

- Windows: `%LOCALAPPDATA%\gchat-reader-<browser>`
- macOS: `~/Library/Application Support/gchat-reader-<browser>` (an existing `~/.local/share/gchat-reader-<browser>` from version 1.0.0 keeps being used)
- Linux: `~/.local/share/gchat-reader-<browser>`

The daemon's key file and log are in `gchat-reader` next to it (for example `~/Library/Application Support/gchat-reader/daemon.log`).

### Register with Claude Code

```sh
claude mcp add gchat -s user -- node "/path/to/gchat-reader/mcp-server.js"
```

On Windows use the Windows path, for example `node "C:\path\to\gchat-reader\mcp-server.js"`.

To use the skill, copy `claude/skills/gchat/` to `~/.claude/skills/gchat/`. Type `/gchat` in Claude Code to check unread messages.

MCP tools:

- `gchat_list_conversations`: recent conversations (spaces, DMs, threads). 🔴 = unread.
- `gchat_read_space`: recent topics of a space or DM, with reply counts and topic IDs.
- `gchat_read_thread`: first message and all replies of a thread.
- `gchat_save_draft`: save a draft to `data/drafts/` (nothing happens in Chat).
- `gchat_list_drafts`: list drafts.
- `gchat_copy_draft`: put a draft on the clipboard and open the target in your normal browser. A human pastes and sends.

### Command line

```sh
node cli.js list
node cli.js space <space/ID or URL> [topics]
node cli.js thread <thread URL>
node cli.js status   # is the daemon running?
node cli.js stop     # stop the daemon and its headless browser
```

The daemon keeps running after a command finishes, so the next read is fast. It exits by itself 2 hours after the last request (`GCHAT_IDLE_MIN`), or when you run `node cli.js stop`.

## Using the watcher

```sh
node watch.js --baseline                      # first time only: mark everything visible as seen (no inbox output)
node watch.js --dry-run                       # try it: read only, write nothing
node patrol-loop.js --every 10 --hours 9-22   # patrol every 10 minutes between 9:00 and 22:00 (no Claude)
```

To stop the loop, create `data/state/patrol-loop.stop` or stop the process. To run `patrol.js` from Task Scheduler (Windows), launchd (macOS) or cron instead, see [docs/scheduling.md](docs/scheduling.md).

In a Claude Code session, ask something like:

> Run `node monitor-events.js` with Monitor. When a line comes out, look into it and tell me.

It prints three kinds of lines:

- `⚠ | ...`: possible secret, 3 patrol failures in a row, or possible blindness.
- `COMMAND | <space> <time> | <text>`: you posted in a space with role `command` (posts starting with `botPrefix` are ignored).
- `NEW | <space> | <time> <sender> | <text>`: someone else posted in a space with role `watch` (thread replies included).

## Configuration (config.json)

- `selfNames`: your display names. Posts from another device do not show "You", so names are also used to recognize your own posts.
- `botPrefix`: prefix of posts made by Claude (or your own tools). In a command space, such posts are not treated as commands.
- `browser`: `edge` (default) or `chrome`. If it is not installed, the other one is used.
- `profileDir`: browser profile folder (empty = default, see above).
- `dataDir`: folder for inbox, state, logs and drafts (default `data`).
- `recycle`: when the daemon replaces its reading tab, `{ "heapMb": 400, "reads": 300, "minutes": 360 }` (0 turns one off). See [Long runs and memory](#long-runs-and-memory).
- `blindHours`: alert "reading may be broken" when none of your posts has been seen for this many hours (default 24).
- `spaces[]`: spaces to watch. `name` (shown in the inbox), `space` (`space/...`, the part after `/chat/` in the Chat URL), `topics` (how many topics to read), `role` (`command` or `watch`).

Environment variables: `GCHAT_CONFIG` (config file), `GCHAT_HOME` (dataDir), `GCHAT_PROFILE`, `GCHAT_BROWSER`, `GCHAT_BROWSER_PATH`, `GCHAT_PORT` (default 47821), `GCHAT_IDLE_MIN` (default 120), `GCHAT_RECYCLE_HEAP_MB` (default 400), `GCHAT_RECYCLE_READS` (default 300), `GCHAT_RECYCLE_MIN` (default 360).

## Long runs and memory

The daemon keeps one headless browser with one Chat tab, and moves between spaces inside that tab (about 1-2 s instead of a 10 s reload). It exits only after `GCHAT_IDLE_MIN` without requests, so when the watcher runs every 10 minutes the daemon, and the tab, may stay up for days. A long-lived single-page app like Google Chat keeps growing in the browser's renderer process (not in Node), so the daemon replaces the tab from time to time:

- Before each read it measures the tab's JavaScript heap (`page.metrics()`). At `GCHAT_RECYCLE_HEAP_MB` (default 400 MB) it opens a new tab and closes the old one. A freshly loaded Chat tab measured about 110-130 MB.
- Backstops for growth the JS heap does not show (DOM, images, caches): after `GCHAT_RECYCLE_READS` reads (default 300) or `GCHAT_RECYCLE_MIN` minutes (default 360). `0` turns a trigger off. The same values can be set in config.json as `recycle`.
- Replacing the tab does not log you out: the login lives in the browser profile, which the new tab shares. The only cost is one full page load (about 10 s) on the next read.
- `node cli.js status` shows the tab's last measured heap, its reads and age, and how many times it was replaced. Each replacement is logged in `daemon.log` with its reason.

The watcher state is bounded too: `seen.json` keeps the last 2000 message IDs and the reply counts of at most `max(200, 5 x topics)` topics per space (topics visible in the latest read are kept first), and `monitor-events.js` drops an unfinished tail that has no `### ` heading after 20 seconds.

## Development

```sh
npm test               # unit tests and offline fixture tests (no login needed)
npm run test:coverage
npm run check          # node --check on every file
```

The fixture tests load synthetic HTML of the Chat page into a headless browser with the network blocked, so a Google UI change shows up as a failing test instead of a silent empty read. End-to-end tests need a real login and run only with `GCHAT_E2E=1`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Notes and limitations

- Opening a space or thread marks it as read in Chat (same as opening it yourself).
- It depends on the page structure (`jsname` and `data-*` attributes). If Google changes the UI, `lib/scrape.js` needs fixing. If the watcher keeps saying "nothing new", first check that `node cli.js space <ID>` can read (that is what the "own posts not seen" alert in patrol.js is for).
- Reply counts ("N replies", "Last Reply") are parsed assuming the Chat UI language is English.
- When patrol.js recovers, it stops only headless browsers that use this tool's own profile, never your normal browser.
- The watcher stores what your account can read in local files. Keeping your organization's and partners' rules (for example, not taking data outside) is the user's responsibility. Do not commit `data/` (already in `.gitignore`).

## About

gchat-reader is a general-purpose tool that AICU wrote for its own Google Workspace operations (for example, keeping up with the Chat spaces around its shared inbox). It contains no organization-specific settings, names or data: `config.example.json` uses placeholders, and everything it reads stays in your local `data/` folder.

- Changes: [CHANGELOG.md](CHANGELOG.md)
- Security policy and threat model: [SECURITY.md](SECURITY.md)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Audit: [docs/DS-930-review.md](docs/DS-930-review.md)

Related public work by the same author on Google Workspace automation: https://github.com/kaitas

## License

MIT License. Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.)
