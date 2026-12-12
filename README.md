# gchat-reader

Read-only Google Chat reader for Claude Code: an MCP server, plus a script-only watcher that wakes Claude **only when something changes**. It never posts to Chat.

[日本語の README](README.ja.md)

- **There is no code that writes to Chat.** No sending, no typing into the compose box, no mark-as-unread, no deleting. Drafts are local Markdown files in `data/drafts/` only.
- It does not use the official Chat API. A dedicated browser (Edge or Chrome, headless) opens chat.google.com and reads the page. No API setup or admin approval is needed; the trade-off is that a Google UI change may require fixing the selectors.

## What's inside

| Part | What it does |
|---|---|
| `mcp-server.js` | MCP server for Claude Code: list conversations (with unread marks), read spaces and threads, save / list / copy drafts |
| `daemon.js` | Reader daemon (127.0.0.1 only, key-protected). Keeps one browser running, so later reads take seconds. Exits 2 hours after the last request |
| `cli.js` | Read from the command line |
| `watch.js` | Appends new messages (including thread replies) of the configured spaces to `data/inbox/YYYY-MM-DD.md`. Masks secrets (tokens, passwords, keys) |
| `patrol.js` | One patrol: runs watch.js, classifies failures and recovers once. Writes alerts to the inbox for 3 failures in a row, possible secrets, and "my own posts not seen for 24 h" (reading is probably broken) |
| `patrol-loop.js` | Runs patrol.js every N minutes (never calls Claude) |
| `monitor-events.js` | Watches the inbox and prints one line only when something needs attention. Run it with the Claude Code Monitor tool, and that line wakes the session |
| `claude/skills/gchat/SKILL.md` | Sample Claude Code skill (`/gchat`: check unread, summarize, draft) |

## Why "wake Claude only on change"

If you wake Claude every 10 minutes with cron or `/loop`, it re-reads the whole (long) conversation each time. You pay for that re-reading even when nothing is new. In practice, usage kept piling up on days with no work at all, and the watcher was silently not reading anything while Claude kept polling it.

So the work is split in two:

1. **Watching runs on scripts only**: `patrol-loop.js` (or `patrol.js` from Task Scheduler / cron). No Claude.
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

Requires Node.js 18+ and Edge (or Chrome).

```sh
git clone https://github.com/aicuai/gchat-reader.git
cd gchat-reader
npm install
cp config.example.json config.json   # edit it (see "Configuration")
node login.js                         # a browser opens; sign in with your Google account (again when it expires)
node cli.js list                      # check that reading works
```

The login session is stored in a dedicated profile (default `%LOCALAPPDATA%/gchat-reader-edge`), outside this folder. Deleting it is the same as logging out.

### Register with Claude Code

```sh
claude mcp add gchat -s user -- node "/path/to/gchat-reader/mcp-server.js"
```

To use the skill, copy `claude/skills/gchat/` to `~/.claude/skills/gchat/`. Type `/gchat` in Claude Code to check unread messages.

| MCP tool | What it does |
|---|---|
| `gchat_list_conversations` | Recent conversations (spaces, DMs, threads). 🔴 = unread |
| `gchat_read_space` | Recent topics of a space / DM, with reply counts and topic IDs |
| `gchat_read_thread` | First message and all replies of a thread |
| `gchat_save_draft` | Save a draft to `data/drafts/` (nothing happens in Chat) |
| `gchat_list_drafts` | List drafts |
| `gchat_copy_draft` | Put a draft on the clipboard and open the target in your normal browser. A human pastes and sends |

### Command line

```sh
node cli.js list
node cli.js space <space/ID or URL> [topics]
node cli.js thread <thread URL>
node daemon.js --status   # is the daemon running?
node daemon.js --stop     # stop it
```

## Using the watcher

```sh
node watch.js --baseline                      # first time only: mark everything visible as seen (no inbox output)
node watch.js --dry-run                       # try it: read only, write nothing
node patrol-loop.js --every 10 --hours 9-22   # patrol every 10 minutes between 9:00 and 22:00 (no Claude)
```

To stop, create `data/state/patrol-loop.stop` or kill the process.

In a Claude Code session, ask something like:

> Run `node monitor-events.js` with Monitor. When a line comes out, look into it and tell me.

It prints three kinds of lines:

| Line | When |
|---|---|
| `⚠ \| ...` | possible secret, 3 patrol failures in a row, possible blindness |
| `COMMAND \| <space> <time> \| <text>` | you posted in a space with role `command` (posts starting with `botPrefix` are ignored) |
| `NEW \| <space> \| <time> <sender> \| <text>` | someone else posted in a space with role `watch` (thread replies included) |

## Configuration (config.json)

| Key | Meaning |
|---|---|
| `selfNames` | Your display names. Posts from another device do not show "You", so names are also used to recognize your own posts |
| `botPrefix` | Prefix of posts made by Claude (or your own tools). In a command space, such posts are not treated as commands |
| `browser` | `edge` (default) or `chrome`. Corporate conditional access may allow sign-in from only one of them |
| `profileDir` | Browser profile folder (empty = default) |
| `dataDir` | Folder for inbox, state, logs and drafts (default `data`) |
| `blindHours` | Alert "reading may be broken" when none of your posts has been seen for this many hours (default 24) |
| `spaces[]` | Spaces to watch: `name` (shown in the inbox), `space` (`space/...`, the part after `/chat/` in the Chat URL), `topics` (how many topics to read), `role` (`command` or `watch`) |

Environment variables: `GCHAT_CONFIG` (config file), `GCHAT_HOME` (dataDir), `GCHAT_PROFILE`, `GCHAT_BROWSER`, `GCHAT_BROWSER_PATH`, `GCHAT_PORT` (default 47821), `GCHAT_IDLE_MIN` (default 120).

## Notes and limitations

- Opening a space or thread marks it as read in Chat (same as opening it yourself).
- It depends on the page structure (`jsname` and `data-*` attributes). If Google changes the UI, `lib/chat.js` needs fixing. If the watcher keeps saying "nothing new", first check that `node cli.js space <ID>` can read (that is what the "own posts not seen" alert in patrol.js is for).
- Reply counts ("N replies", "Last Reply") are parsed assuming the Chat UI language is English.
- Mainly used on Windows. Default browser paths for macOS and Linux are included but not well tested. Killing leftover browsers during recovery is Windows only.
- The watcher stores what your account can read in local files. Keeping your organization's and partners' rules (for example, not taking data outside) is the user's responsibility. Do not commit `data/` (already in `.gitignore`).

## About

gchat-reader is a general-purpose tool that AICU wrote for its own Google Workspace operations (for example, keeping up with the Chat spaces around its shared inbox). It contains no organization-specific settings, names or data: `config.example.json` uses placeholders, and everything it reads stays in your local `data/` folder.

Related public work by the same author on Google Workspace automation: https://github.com/kaitas

## License

MIT License. Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.)

