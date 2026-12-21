// Drafts path guard and topic validation (lib/drafts.js). Uses a temporary GCHAT_HOME.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gchat-test-'));
process.env.GCHAT_HOME = home;
const drafts = require('../lib/drafts');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

test('saveDraft writes into drafts/ and readDraft reads the body back', () => {
  const r = drafts.saveDraft({ target: 'space/AAAA', topic: 'TTTT', text: 'Hello\nworld\n\n', title: 't' });
  assert.equal(path.dirname(r.file), drafts.DIR);
  assert.equal(r.url, 'https://chat.google.com/app/chat/AAAA/topic/TTTT');
  const d = drafts.readDraft(path.basename(r.file));
  assert.equal(d.text, 'Hello\nworld');
  assert.equal(d.url, r.url);
  assert.equal(drafts.listDrafts().length, 1);
});

test('drafts path guard: a path outside drafts/ is reduced to its base name inside drafts/', () => {
  const outside = path.join(home, 'secret.md');
  fs.writeFileSync(outside, 'do not read');
  assert.throws(() => drafts.readDraft(outside), { code: 'ENOENT' });
  assert.throws(() => drafts.readDraft('../secret.md'), { code: 'ENOENT' });
});

test('drafts path guard: only .md files are read', () => {
  fs.mkdirSync(drafts.DIR, { recursive: true });
  fs.writeFileSync(path.join(drafts.DIR, 'notes.txt'), 'x');
  assert.throws(() => drafts.readDraft('notes.txt'), /only be read from the drafts folder/);
  assert.throws(() => drafts.readDraft('/etc/passwd'), /only be read from the drafts folder/);
});

test('topic validation: a topic with path characters is refused', () => {
  for (const bad of ['../x', 'a/b', 'a b', 'a.md']) {
    assert.throws(() => drafts.saveDraft({ target: 'space/AAAA', topic: bad, text: 'x' }), /topic must be/, bad);
  }
});

test('target validation: a bad space is refused before anything is written', () => {
  assert.throws(() => drafts.saveDraft({ target: '../../x', text: 'x' }), /Cannot understand the space/);
});

test('clipboard and open commands per OS', () => {
  assert.deepEqual(drafts.clipboardCommand('darwin', {}), { cmd: 'pbcopy', args: [] });
  assert.equal(drafts.clipboardCommand('win32', {}).cmd, 'powershell.exe');
  assert.deepEqual(drafts.clipboardCommand('linux', {}), { cmd: 'xclip', args: ['-selection', 'clipboard'] });
  assert.equal(drafts.clipboardCommand('linux', { WAYLAND_DISPLAY: 'wayland-0' }).cmd, 'wl-copy');
  assert.equal(drafts.openCommand('darwin'), 'open');
  assert.equal(drafts.openCommand('win32'), 'explorer.exe');
  assert.equal(drafts.openCommand('linux'), 'xdg-open');
});

test('openInBrowser refuses anything that is not a Chat space or thread URL', () => {
  for (const bad of ['file:///etc/passwd', 'https://evil.example/', 'https://chat.google.com/app/chat/A; rm -rf', '']) {
    assert.throws(() => drafts.openInBrowser(bad), /Refusing to open/, bad);
  }
});
