const test = require('node:test');
const assert = require('node:assert/strict');
const { findBrowser, candidates } = require('../lib/browser-path');

const MAC_EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const MAC_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const only = (...p) => x => p.includes(x);

test('macOS without Edge falls back to Chrome and says so', () => {
  const b = findBrowser({ preferred: 'edge', platform: 'darwin', env: {}, exists: only(MAC_CHROME) });
  assert.deepEqual([b.name, b.exe], ['chrome', MAC_CHROME]);
  assert.match(b.note, /edge was not found; using chrome instead \(set GCHAT_BROWSER=chrome/);
});

test('the preferred browser is used when present, with no note', () => {
  const b = findBrowser({ preferred: 'edge', platform: 'darwin', env: {}, exists: only(MAC_EDGE, MAC_CHROME) });
  assert.deepEqual([b.name, b.exe, b.note], ['edge', MAC_EDGE, '']);
});

test('GCHAT_BROWSER=chrome prefers Chrome', () => {
  const b = findBrowser({ preferred: 'chrome', platform: 'darwin', env: {}, exists: only(MAC_EDGE, MAC_CHROME) });
  assert.equal(b.name, 'chrome');
});

test('Chrome missing falls back to Edge', () => {
  const b = findBrowser({ preferred: 'chrome', platform: 'darwin', env: {}, exists: only(MAC_EDGE) });
  assert.equal(b.name, 'edge');
  assert.match(b.note, /chrome was not found; using edge/);
});

test('an explicit browser path is used as is', () => {
  const b = findBrowser({ preferred: 'chrome', browserPath: '/x/chrome', platform: 'linux', env: {}, exists: () => false });
  assert.deepEqual([b.name, b.exe], ['chrome', '/x/chrome']);
});

test('nothing installed returns an empty path', () => {
  assert.equal(findBrowser({ platform: 'win32', env: {}, exists: () => false }).exe, '');
});

test('Windows candidates include per-user installs under %LOCALAPPDATA%', () => {
  const c = candidates('chrome', { platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' } });
  assert.ok(c.includes('C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'));
  assert.ok(c.includes('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'));
});

test('macOS candidates include ~/Applications', () => {
  assert.ok(candidates('chrome', { platform: 'darwin', env: { HOME: '/Users/u' } }).includes('/Users/u/Applications/' + MAC_CHROME.slice('/Applications/'.length)));
});

test('an unknown browser name is treated as edge', () => {
  assert.equal(findBrowser({ preferred: 'firefox', platform: 'darwin', env: {}, exists: only(MAC_EDGE) }).name, 'edge');
});
