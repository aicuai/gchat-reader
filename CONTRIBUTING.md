# Contributing

Thank you for helping. Please read this first; it is short.

## Ground rules

- **Read-only, always.** Do not add any code path that types into, sends to, deletes from, or marks as unread in Google Chat. Pull requests that do will be closed.
- **No real chat content anywhere.** Not in code, test fixtures, commits, issues, pull requests or screenshots. That includes names of real people and organizations, real space or topic IDs, email addresses, and tokens. Use synthetic data such as `Alice Example` and `SPACE001`.
- **English** for code, comments, messages and docs. `README.ja.md` is the Japanese translation of `README.md`; update both when you change user-facing behaviour.

## Development

Requires Node.js 20 or 22 and, for the fixture tests, Edge or Chrome.

```sh
npm ci
npm run check          # node --check on every file
npm test               # unit tests and offline fixture tests (no login needed)
npm run test:coverage  # the same, with a coverage report
```

- Fixture tests (`test/scrape.test.js`) load `test/fixtures/*.html` into a headless browser with all network requests blocked. They are skipped if no browser is found; set `GCHAT_TEST_BROWSER` to a browser executable to choose one.
- End-to-end tests need a real login (`node login.js`) and a test space **you own**: `GCHAT_E2E=1 GCHAT_E2E_SPACE=space/<ID> node --test test/e2e.test.js` (PowerShell: `$env:GCHAT_E2E=1; $env:GCHAT_E2E_SPACE='space/<ID>'; node --test test/e2e.test.js`). They are skipped by default and never run in CI. Do not paste their output anywhere.

## Test first

Every fix and every OS-specific branch starts with a failing test:

1. Write a test that shows the problem. Name it after the finding (for example `daemon key check: a replayed request is refused`).
2. Run it and see it fail.
3. Fix the code, and see it pass.

Logic that depends on the OS takes the platform and environment as arguments (see `lib/config.js` `resolve()` and `lib/browser-path.js`), so all three platforms can be tested on any machine.

When Google changes the Chat UI, first update or add a synthetic fixture that reproduces the new structure, then fix the selectors in `lib/scrape.js`.

## Pull requests

- Work on a branch; do not push to `main`.
- CI must pass on macOS, Windows and Linux (Node 20 and 22).
- Add a line to `CHANGELOG.md` under "Unreleased".
