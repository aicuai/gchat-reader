// Config resolution per platform (lib/config.js resolve()). Platform, env, home and file checks are injected.
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolve, appDataDir } = require('../lib/config');

const none = () => false;
const only = (...paths) => p => paths.includes(p);

test('appDataDir per OS', () => {
  assert.equal(appDataDir({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, homedir: 'C:\\Users\\u' }), 'C:\\Users\\u\\AppData\\Local');
  assert.equal(appDataDir({ platform: 'win32', env: {}, homedir: 'C:\\Users\\u' }), 'C:\\Users\\u\\AppData\\Local');
  assert.equal(appDataDir({ platform: 'darwin', env: {}, homedir: '/Users/u' }), '/Users/u/Library/Application Support');
  assert.equal(appDataDir({ platform: 'linux', env: {}, homedir: '/home/u' }), '/home/u/.local/share');
  assert.equal(appDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/x' }, homedir: '/home/u' }), '/x');
});

test('macOS: profile and state live under ~/Library/Application Support', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const c = resolve({}, { platform: 'darwin', env: {}, homedir: '/Users/u', exists: only(chrome), root: '/repo' });
  assert.equal(c.browser, 'chrome');
  assert.equal(c.browserPath, chrome);
  assert.match(c.browserNote, /edge was not found; using chrome/);
  assert.equal(c.profileDir, '/Users/u/Library/Application Support/gchat-reader-chrome');
  assert.equal(c.stateDir, '/Users/u/Library/Application Support/gchat-reader');
  assert.equal(c.dataDir, '/repo/data');
});

test('macOS: an existing pre-1.1.0 folder under ~/.local/share keeps being used', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const c = resolve({ browser: 'chrome' }, {
    platform: 'darwin', env: {}, homedir: '/Users/u', root: '/repo',
    exists: only(chrome, '/Users/u/.local/share/gchat-reader-chrome', '/Users/u/.local/share/gchat-reader'),
  });
  assert.equal(c.profileDir, '/Users/u/.local/share/gchat-reader-chrome');
  assert.equal(c.stateDir, '/Users/u/.local/share/gchat-reader');
  assert.equal(c.browserNote, '');
});

test('Windows: profile under %LOCALAPPDATA%, Edge by default', () => {
  const env = { LOCALAPPDATA: 'C:\\L', PROGRAMFILES: 'C:\\PF', 'PROGRAMFILES(X86)': 'C:\\PF86' };
  const edge = 'C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe';
  const c = resolve({}, { platform: 'win32', env, homedir: 'C:\\Users\\u', exists: only(edge), root: 'C:\\repo' });
  assert.equal(c.browser, 'edge');
  assert.equal(c.browserPath, edge);
  assert.equal(c.profileDir, 'C:\\L\\gchat-reader-edge');
  assert.equal(c.stateDir, 'C:\\L\\gchat-reader');
  assert.equal(c.dataDir, 'C:\\repo\\data');
});

test('Linux: profile under ~/.local/share', () => {
  const c = resolve({}, { platform: 'linux', env: {}, homedir: '/home/u', exists: only('/usr/bin/google-chrome'), root: '/repo' });
  assert.equal(c.browser, 'chrome');
  assert.equal(c.profileDir, '/home/u/.local/share/gchat-reader-chrome');
});

test('environment variables win over the config file', () => {
  const env = { GCHAT_BROWSER: 'chrome', GCHAT_BROWSER_PATH: '/opt/c', GCHAT_PROFILE: '/p', GCHAT_HOME: '/h' };
  const c = resolve({ browser: 'edge', profileDir: '/cfg', dataDir: 'd' }, { platform: 'linux', env, homedir: '/home/u', exists: none, root: '/repo' });
  assert.equal(c.browser, 'chrome');
  assert.equal(c.browserPath, '/opt/c');
  assert.equal(c.profileDir, '/p');
  assert.equal(c.dataDir, '/h');
});

test('no browser found: empty path, preferred name kept, defaults filled', () => {
  const c = resolve({}, { platform: 'linux', env: {}, homedir: '/home/u', exists: none, root: '/repo' });
  assert.equal(c.browser, 'edge');
  assert.equal(c.browserPath, '');
  assert.deepEqual([c.spaces, c.selfNames, c.botPrefix], [[], [], '']);
});
