// Patrol failure classifier and headless-browser matching (lib/patrol-lib.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, flaggedItems, isOurHeadless, headlessPidsFromPs } = require('../lib/patrol-lib');

test('classify: login, seen, daemon, unknown', () => {
  assert.equal(classify('failed: Login expired. Run node login.js'), 'login');
  assert.equal(classify('failed: seen.json is corrupted (Unexpected token)'), 'seen');
  for (const s of ['Could not start the daemon', 'connect ECONNREFUSED 127.0.0.1:47821', 'Daemon response timed out', 'Protocol error (Target.createTarget)', 'Target closed', 'Session closed']) {
    assert.equal(classify(s), 'daemon', s);
  }
  assert.equal(classify('No spaces to watch'), 'unknown');
  assert.equal(classify(''), 'unknown');
});

test('classify: login wins over daemon words in the same output', () => {
  assert.equal(classify('daemon said: Login expired. Run node login.js'), 'login');
});

test('flaggedItems picks only flagged entries with an id', () => {
  const out = [
    '2 new', '',
    '### 2026-01-01 10:00 · Alice · team', 'id=m1', '> token: [masked]', '⚠ Looks like it contains a secret (masked). Consider deleting the post and revoking the secret.',
    '### 2026-01-01 10:01 · Bob · team', 'id=m2', '> hello',
  ].join('\n');
  assert.deepEqual(flaggedItems(out), [{ head: '2026-01-01 10:00 · Alice · team', id: 'm1', first: 'token: [masked]' }]);
});

const PROFILE = '/Users/u/Library/Application Support/gchat-reader-chrome';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test('isOurHeadless: our headless main process matches', () => {
  assert.ok(isOurHeadless(`${CHROME} --user-data-dir=${PROFILE} --remote-debugging-port=0 --headless=new about:blank`, PROFILE));
  assert.ok(isOurHeadless(`"${CHROME}" "--user-data-dir=${PROFILE}" --headless=new`, PROFILE));
});

test('isOurHeadless: never matches child processes, headed browsers or other profiles', () => {
  assert.ok(!isOurHeadless(`${CHROME} --type=renderer --user-data-dir=${PROFILE} --headless=new`, PROFILE));
  assert.ok(!isOurHeadless(`${CHROME} --user-data-dir=${PROFILE} --remote-debugging-port=0`, PROFILE));
  assert.ok(!isOurHeadless(`${CHROME} --user-data-dir=${PROFILE}2 --headless=new`, PROFILE));
  assert.ok(!isOurHeadless(`${CHROME} --headless=new`, PROFILE));
  assert.ok(!isOurHeadless(`${CHROME} --user-data-dir=/Users/u/Library/Application Support/Google/Chrome --headless`, PROFILE));
});

test('headlessPidsFromPs parses ps -axww -o pid=,args= output', () => {
  const ps = [
    `  101 ${CHROME} --user-data-dir=${PROFILE} --remote-debugging-port=0 --headless=new about:blank`,
    `  102 ${CHROME} --type=gpu-process --user-data-dir=${PROFILE} --headless=new`,
    `  103 ${CHROME}`,
    `  104 /bin/zsh`,
    '',
  ].join('\n');
  assert.deepEqual(headlessPidsFromPs(ps, PROFILE), [101]);
  assert.deepEqual(headlessPidsFromPs('', PROFILE), []);
});
