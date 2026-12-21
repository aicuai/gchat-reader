// End-to-end tests against the real Google Chat with your logged-in profile. Skipped unless GCHAT_E2E=1.
// Run node login.js first. Use a test space you own: set GCHAT_E2E_SPACE=space/<ID>. Opening it marks it as read.
// Never paste the output of these tests into issues: it contains real chat content.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const skip = process.env.GCHAT_E2E === '1' ? false : 'set GCHAT_E2E=1 to run (needs a login and a browser)';
const cli = (...args) => execFileSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), ...args], { encoding: 'utf8', timeout: 180000 });

test('e2e: list conversations', { skip }, () => {
  assert.match(cli('list'), /^# Recent conversations \(\d+, newest first\)/);
});

test('e2e: read the test space', { skip: skip || (process.env.GCHAT_E2E_SPACE ? false : 'set GCHAT_E2E_SPACE') }, () => {
  assert.match(cli('space', process.env.GCHAT_E2E_SPACE, '3'), /^# .+\nhttps:\/\/chat\.google\.com\/app\/chat\//);
});

test('e2e: status and stop', { skip }, () => {
  assert.match(cli('status'), /^running/);
  assert.match(cli('stop'), /^stopped/);
});
