# DS-930 review of gchat-reader

Review of gchat-reader 1.0.0 (commit fa95b7c) using three prompts from the Japanese Digital Agency's *AI-Driven Development Practical Guidebook* (DS-930, section 2.2), as collected in https://github.com/aicuai/GenAI-Steam/tree/main/ds930-prompts:

1. Existing-code survey (2.2.5 ①): files and roles, impact of a change, what tests can and cannot confirm; what was checked in the code is kept apart from what is inferred.
2. Code review (2.2.6 ②): security (OWASP Top 10, input validation, authentication, secrets, cryptography), correctness, missing tests, performance, usability, licensing. Findings are graded **critical** (must be fixed before release), **should fix** and **minor**.
3. AI-ready documentation check (2.2.4 ④): can an AI (and a person) read the docs correctly: structure, ambiguity, unstated assumptions, version and related-document references.

Reviewed: 2026-12-22. Fixes are in the pull request for issue #1 (version 1.1.0). This document gives locations only for secrets and personal data, never values.

## 1. Existing-code survey

Checked by reading the code:

- `mcp-server.js`: MCP server over stdio, six tools. Reads go to the daemon; drafts are local files. Output is masked.
- `daemon.js`: local HTTP server on 127.0.0.1 that owns one headless browser. In 1.0.0 it authenticated callers with a key sent in a header.
- `lib/daemon-client.js`: starts the daemon when needed and calls it. Used by the MCP server, CLI, watcher and `login.js`.
- `lib/chat.js`: drives the Chat web UI (navigation, scrolling) and reads the DOM through `page.evaluate`.
- `lib/browser.js`: spawns Edge or Chrome with a dedicated profile and connects through the DevTools port written to `DevToolsActivePort`.
- `lib/config.js`: config file plus environment variables; decides profile and state folders.
- `lib/drafts.js`: writes, lists and reads drafts; puts a draft on the clipboard and opens the Chat URL in the normal browser.
- `lib/mask.js`, `lib/format.js`: masking and Markdown output.
- `watch.js`, `patrol.js`, `patrol-loop.js`, `monitor-events.js`: script-only watcher pipeline writing to `data/inbox`.

Impact of the planned changes:

- Changing the daemon protocol affects every caller of `lib/daemon-client.js` (`mcp-server.js`, `cli.js`, `watch.js`, `login.js`, `daemon.js --status/--stop`, and `patrol.js` through `daemon.js --status`). All of them go through `call()`, so the protocol change is contained in `lib/auth.js`, `lib/daemon-server.js` and `lib/daemon-client.js`. A daemon from 1.0.0 that is still running will refuse the new signatures (403); the new client reports this instead of starting a second daemon. Restarting it (`node cli.js stop`, or wait for the idle exit) resolves it.
- Changing the default folders on macOS would lose an existing login, so an existing 1.0.0 folder under `~/.local/share` keeps being used.
- The DOM-reading functions moved unchanged from `lib/chat.js` to `lib/scrape.js`.

Tests: 1.0.0 had no tests and no `test` script. Nothing could be confirmed automatically. After the change, unit tests cover all pure logic and the daemon protocol, and fixture tests cover the DOM reading offline. A real login, real Chat UI changes and the Windows Task Scheduler and macOS launchd setups can only be confirmed manually (QA phases in issue #1, `docs/qa-windows.md`).

Inferred, not verified: that Google's real markup still matches the synthetic fixtures. The fixtures were written from the selectors in the code, not copied from a real page (by rule, no real content is stored).

## 2. Code review findings

### Critical

**C1. A 403 from the daemon port was treated as "daemon not running", and the key was sent to whatever held the port** (`lib/daemon-client.js`, `call()` and `ensureDaemon()`).
If another program, or a daemon with a different key, held port 47821, the client marked the 403 as `NODAEMON`, started another daemon (which then exited with EADDRINUSE) and kept sending the raw key in `X-Gchat-Key` to that program.
Fixed: the key is never sent (see C2). A 403 is reported as `AUTH` with an explanation and no second daemon is started. An unsigned reply is reported as `IMPOSTOR`. Tests: `daemon.test.js` "client: 403 is reported as AUTH", "client: an unsigned 200 reply ... IMPOSTOR", "client: the key itself never appears in the request".

**C2. The daemon key travelled in clear over the socket and was compared with `!==`** (`daemon.js`).
Any program that could observe or impersonate the endpoint learned the key, and the comparison was not constant-time.
Fixed: requests carry an HMAC-SHA256 of method, path, nonce, timestamp and body hash (`lib/auth.js`). Signatures are compared with `crypto.timingSafeEqual`, timestamps older than 60 s and reused nonces are refused, and replies are signed. Tests: `daemon.test.js` "daemon key check: ..." (wrong key, malformed headers, old raw-key header, tampered body, replay, stale timestamp, constant-time comparison).

### Should fix

**S1. No request-body size limit** (`daemon.js`). A local program could make the daemon buffer unlimited data.
Fixed: 64 KB limit, 413 for a declared or streamed oversize body. Tests: "body-size limit: ...".

**S2. `daemon.json` was created with default permissions** (`daemon.js`). On macOS and Linux the usual umask makes it readable by other accounts.
Fixed: the file is written with mode `0600` in a `0700` folder. On Windows, `%LOCALAPPDATA%` is already private to the account. Manually verified on Linux (`-rw-------`).

**S3. The headless browser keeps a DevTools (remote debugging) port open on 127.0.0.1** (`lib/browser.js`).
DevTools has no authentication, so any program on the machine could control the logged-in browser while it runs.
**Not fixed, explained.** The browser is spawned by us and reached through `--remote-debugging-port=0` because some Edge versions relaunch themselves and the first process exits; `puppeteer.launch` (and a pipe transport tied to the first process) then fails while the real Edge keeps the profile locked. A program that can reach the port as the same user can also read the profile's cookie store directly, so the port does not lower the bar for same-user programs. On shared machines the remaining exposure is limited by: a random port, loopback only, the browser being closed when the daemon exits (2 h idle by default, `GCHAT_IDLE_MIN`), and `node cli.js stop`. `tryConnect` now also validates the contents of `DevToolsActivePort` before connecting. A pipe-based transport can be revisited once the Edge relaunch case is tested on Windows. Documented in `SECURITY.md`.

**S4. `package-lock.json` was not committed.** Dependency versions were not pinned. Fixed: committed, CI uses `npm ci`.

**S5. Thread topic IDs from MCP input went into a URL and a CSS selector unchecked** (`lib/chat.js` `readThread`). Fixed: must match `[\w-]+`.

**S6. `gchat_copy_draft` opened whatever URL a draft header contained** (`lib/drafts.js` `openInBrowser`). Draft files are plain text in the data folder; on Windows `explorer.exe` with a crafted value could open a local file instead of a web page.
Fixed: only `https://chat.google.com/app/chat/<id>[/topic/<id>]` is opened. Test: "openInBrowser refuses anything that is not a Chat space or thread URL".

**S7. Gmail-embedded Chat URLs were parsed wrongly** (`lib/chat.js` `parseTarget`): `mail.google.com/chat/u/0/#chat/space/<ID>` became space `u`. Fixed, with tests for Gmail space and DM URLs.

**S8. Route lookup reached `Object.prototype`** (`daemon.js` `ROUTES[name]`): `/constructor` ran `Object(body)`. Harmless but unintended. Fixed with an own-property check. Test: "routes cannot reach Object.prototype members".

**S9. macOS was not really supported** (`lib/browser.js`, `lib/config.js`, `patrol.js`): Edge default with no fallback, profile under `~/.local/share`, recovery only on Windows, no way to stop the daemon other than `kill`.
Fixed: fallback to the other browser with a note; `~/Library/Application Support` (keeping an existing 1.0.0 folder); `ps`-based recovery that matches only headless main processes using our exact profile; `node cli.js status` / `stop`. Tests: `config.test.js`, `browser-path.test.js`, `patrol-lib.test.js`.

**S10. No tests and no CI.** Fixed: `node:test` suite, synthetic DOM fixtures, CI on macOS, Windows and Ubuntu with Node 20 and 22.

### Minor

**M1. Left-navigation names lose the words "Space", "Conversation" and "App"** (`lib/scrape.js` `STRIP`). The regex strips the UI labels, but also those words inside a real name. Not fixed: the Home list (the main source) is not affected, and a safe fix needs real markup to tell the label from the name. Noted here and covered by a fixture that uses a name without those words.

**M2. Reply counts and "Last Reply" are parsed from English UI text.** Not fixed (documented in the README). Attachment labels also accept the Japanese word.

**M3. Japanese comments in `lib/drafts.js`.** Fixed (English).

**M4. Linux clipboard needed `xclip` even on Wayland.** `wl-copy` is used when `WAYLAND_DISPLAY` is set.

**M5. Masking is pattern-based.** It cannot catch every secret. Stated in `SECURITY.md`.

### Performance

No concerns for the intended use (one user, one tab, serial requests). The daemon serialises requests; a slow read delays the next one, which is intended (single tab).

Follow-up (memory, after the audit): the single tab could stay open for days while the watcher keeps the daemon busy, and a long-lived Chat tab grows in the renderer process. The daemon now replaces the tab by its measured JS heap, with read-count and age backstops; a lost browser connection is disconnected before reconnecting; the watcher's reply counts and the event monitor's tail buffer are bounded. See the README section "Long runs and memory".

### Usability and accessibility

CLI and MCP messages are plain English sentences that say what to do next (for example "Login expired. Run node login.js"). The new `AUTH`/`IMPOSTOR` errors say which port and how to resolve it.

### Licensing

No third-party code is copied into the repository. Runtime dependencies are MIT, ISC, BSD-2/3-Clause and Apache-2.0 (checked with `npm ls`), all compatible with MIT. `CODE_OF_CONDUCT.md` is the Contributor Covenant 2.1, with its attribution.

### Secrets and personal data

Searched the tracked files for email addresses, Chat space IDs and token formats. None found. `config.example.json` uses placeholders. The copyright line names the author, which is intended.

## 3. AI-ready documentation check

- README tables were replaced with lists, which read more reliably as plain text (for example in a terminal or an AI context window).
- Paths were Windows-only (`%LOCALAPPDATA%`). Fixed: each path is given for Windows, macOS and Linux.
- Unstated assumptions: English Chat UI, opening marks as read, the daemon keeps running after the CLI exits. Fixed: stated in the README under "Notes and limitations" and in the disclaimer.
- Version and related documents: the README did not point to the changelog, security policy or contributing guide. Fixed. `README.ja.md` now states that the English README is authoritative.
- The skill (`claude/skills/gchat/SKILL.md`) referred to a Windows-only log path. Fixed. Its description keeps three Japanese trigger phrases on purpose, so that Japanese requests also trigger it.

## Status

Every critical and should-fix finding is fixed, except S3, which is explained above.
