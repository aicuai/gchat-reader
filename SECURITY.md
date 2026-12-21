# Security policy

## Reporting a vulnerability

Please report vulnerabilities **privately**: open the Security tab of this repository and click "Report a vulnerability" (GitHub private vulnerability reporting). Do not open a public issue.

In the report, describe the problem and how to reproduce it. **Do not include real chat content, tokens, cookies, `daemon.json`, browser profiles, or screenshots that show names.** Synthetic examples are enough.

We aim to acknowledge a report within 7 days. Fixes are released as a new version and noted in `CHANGELOG.md`.

Supported versions: the latest release only.

## Threat model

gchat-reader reads Google Chat through **your own logged-in browser session**. Anyone who can use that session can read what you can read. Keep that in mind when you decide where to run it.

What it runs on your machine:

- **A dedicated browser profile** (`<app data>/gchat-reader-<browser>`; `%LOCALAPPDATA%` on Windows, `~/Library/Application Support` on macOS, `~/.local/share` on Linux). It holds your Google login cookies. Deleting the folder logs you out. Treat it like a password.
- **A local daemon** (`daemon.js`) that listens on `127.0.0.1` only (port 47821 by default, `GCHAT_PORT`). It keeps one headless browser open and exits after 2 hours without requests (`GCHAT_IDLE_MIN`).
  - The daemon writes a random key to `<app data>/gchat-reader/daemon.json`, readable only by your account.
  - Every request is signed with that key (HMAC-SHA256 over the method, path, a fresh nonce, a timestamp and the body hash). The key itself is never sent. Old or replayed requests are refused, and signatures are compared in constant time.
  - The daemon signs its replies, so a client refuses to talk to another program that holds the port.
  - Request bodies over 64 KB are refused.
- **The browser's DevTools port**, on `127.0.0.1` and a random port, while the headless browser runs. DevTools has no authentication. Another program running on the same machine could connect to it while it is open. This is the same trust level as the profile folder itself, which such a program could also read. On a shared machine, stop the daemon when you are done (`node cli.js stop`) or shorten `GCHAT_IDLE_MIN`. See `docs/DS-930-review.md`.
- **Local files**: the watcher's inbox and state (`data/`) and drafts (`data/drafts/`) contain real chat content. They never leave your machine. Do not commit them (they are in `.gitignore`).

What it does **not** do:

- It never writes to Chat: no sending, no typing in the compose box, no deleting, no mark-as-unread. There is no code path for it. Opening a space or thread does mark it as **read**, as it would in your own browser.
- No telemetry. It talks only to `chat.google.com` (through the browser) and to the local daemon.
- `gchat_copy_draft` puts a local draft on your clipboard and opens the Chat URL in your normal browser. Only files inside the drafts folder can be copied, and only `chat.google.com` space or thread URLs are opened.

Output masking (`lib/mask.js`) hides common token and password formats in what this tool prints and stores. It is a safety net, not a guarantee.
