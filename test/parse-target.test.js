const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTarget } = require('../lib/chat');

test('parseTarget: space/<ID>', () => assert.deepEqual(parseTarget('space/AAAA1234'), { id: 'AAAA1234' }));
test('parseTarget: dm/<ID>', () => assert.deepEqual(parseTarget('dm/BBBB'), { id: 'BBBB' }));
test('parseTarget: bare ID with spaces around', () => assert.deepEqual(parseTarget('  CCCC_dd-1 '), { id: 'CCCC_dd-1' }));
test('parseTarget: chat.google.com space URL', () =>
  assert.deepEqual(parseTarget('https://chat.google.com/app/chat/AAAA1234'), { id: 'AAAA1234', topic: undefined }));
test('parseTarget: chat.google.com thread URL', () =>
  assert.deepEqual(parseTarget('https://chat.google.com/app/chat/AAAA1234/topic/TTTT9'), { id: 'AAAA1234', topic: 'TTTT9' }));
test('parseTarget: Gmail-embedded room URL', () =>
  assert.deepEqual(parseTarget('https://mail.google.com/chat/u/0/#chat/space/AAAA1234'), { id: 'AAAA1234', topic: undefined }));
test('parseTarget: refuses path traversal and odd characters', () => {
  for (const bad of ['../etc', 'space/../x', 'a b', 'space/', '<script>', 'https://evil.example/chat/AAAA']) {
    assert.throws(() => parseTarget(bad), /Cannot understand the space/, bad);
  }
});
test('parseTarget: Gmail-embedded DM URL', () =>
  assert.deepEqual(parseTarget('https://mail.google.com/chat/u/0/#chat/dm/DDDD'), { id: 'DDDD', topic: undefined }));
test('parseTarget: old chat.google.com/room/<ID>/<topic> URL', () =>
  assert.deepEqual(parseTarget('https://chat.google.com/room/RRRR/TTTT'), { id: 'RRRR', topic: 'TTTT' }));
