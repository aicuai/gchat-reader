# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.1.0] - 2026-12-22

Audit against DS-930 (see `docs/DS-930-review.md`), macOS support, tests, memory bounds for long runs and open-source housekeeping.

### Security
- The daemon key is no longer sent over the socket. Requests are signed with HMAC-SHA256 (nonce, timestamp, body hash), compared in constant time, and replays are refused. Replies are signed too, so clients refuse a program that is not our daemon.
- A 403 from the daemon port is no longer treated as "daemon not running" (which started a second daemon and resent the key).
- Request bodies over 64 KB are refused (413). Invalid JSON gets 400. Route names cannot reach `Object.prototype`.
- `daemon.json` is created readable only by you (`0600`), in a `0700` folder.
- Thread topic IDs are validated before they go into a URL or CSS selector.
- `gchat_copy_draft` opens only `chat.google.com` space and thread URLs.
- Drafts are read only from the drafts folder, and the topic is validated (fa95b7c). More masking patterns (fa95b7c).

### Added
- macOS support: if the chosen browser is missing, the other one is used, with a note. Per-user installs (`%LOCALAPPDATA%` on Windows, `~/Applications` on macOS) are found.
- Profile and state folders under `~/Library/Application Support` on macOS (an existing `~/.local/share` folder from 1.0.0 keeps being used).
- `patrol.js` recovery stops leftover headless browsers on macOS and Linux too (only processes using this tool's profile).
- `node cli.js status` and `node cli.js stop`.
- Tests with `node:test` (`npm test`, `npm run test:coverage`), synthetic HTML fixtures for the Chat page, and E2E tests behind `GCHAT_E2E=1`.
- CI on macOS, Windows and Ubuntu with Node 20 and 22.
- `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, this changelog, issue and pull request templates, scheduling docs for Task Scheduler, launchd and cron.
- `package-lock.json` is committed.

### Fixed
- Long runs: the daemon's single Chat tab is replaced when its JavaScript heap reaches `GCHAT_RECYCLE_HEAP_MB` (default 400), with read-count and age backstops (`GCHAT_RECYCLE_READS` 300, `GCHAT_RECYCLE_MIN` 360) or config `recycle`. The login is kept (it lives in the profile). `node cli.js status` shows the tab's heap, reads, age and replacements (`lib/recycle.js`, `lib/tab.js`).
- A closed or crashed tab is reopened on the existing browser connection, and a lost connection is disconnected before reconnecting, so stale connections do not pile up.
- `seen.json` reply counts are capped per space (topics visible now are kept first) instead of growing forever (`lib/seen.js`).
- `monitor-events.js` drops an unfinished tail without a `### ` heading after 20 s, so its buffer cannot grow without bound.
- Gmail-embedded Chat URLs (`mail.google.com/chat/u/0/#chat/space/<ID>`) were parsed as space `u`.

### Changed
- Node.js 20 or later is required.
- Everything (comments, messages, docs, skill) is in English; `README.ja.md` is the Japanese translation.

## [1.0.0] - 2026-12

- First public version: MCP server, reader daemon, CLI, watcher, patrol and event monitor.

[Unreleased]: https://github.com/aicuai/gchat-reader/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/aicuai/gchat-reader/compare/fa95b7c...v1.1.0
