// Reply-count cap for the watcher state (lib/seen.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { capReplies } = require('../lib/seen');

test('capReplies keeps everything under the cap', () => {
  assert.deepEqual(capReplies({ tA: 1, tB: 2 }, ['tA'], 10), { tA: 1, tB: 2 });
});

test('capReplies drops the least recently visible topics first', () => {
  const r = { tA: 1, tB: 2, tC: 3, tD: 4 };
  // tA is still visible, so it moves to the end and survives; tB and tC are the oldest.
  assert.deepEqual(capReplies(r, ['tA', 'tD'], 2), { tD: 4, tA: 1 });
});

test('capReplies does not grow without bound over many runs', () => {
  let r = {};
  for (let run = 0; run < 100; run++) {
    const visible = Array.from({ length: 30 }, (_, i) => `t${run}x${i}`);
    for (const t of visible) r[t] = 1;
    r = capReplies(r, visible, 200);
  }
  assert.equal(Object.keys(r).length, 200);
  assert.ok('t99x0' in r, 'the latest run is kept');
});

test('capReplies ignores unknown and empty topic IDs and does not change its input', () => {
  const r = { tA: 1 };
  assert.deepEqual(capReplies(r, [undefined, '', 'tZ'], 5), { tA: 1 });
  assert.deepEqual(r, { tA: 1 });
  assert.deepEqual(capReplies(undefined, [], 5), {});
});
