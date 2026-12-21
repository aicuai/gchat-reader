const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../lib/format');

const t0 = new Date(2026, 0, 2, 3, 4).getTime(); // local time, so the test does not depend on the time zone
const msg = (o = {}) => ({ id: 'm1', sender: 'Alice Example', self: false, time: t0, text: 'hello', links: [], attachments: [], ...o });

test('fmtTime: local YYYY-MM-DD HH:MM, empty for 0', () => {
  assert.equal(f.fmtTime(t0), '2026-01-02 03:04');
  assert.equal(f.fmtTime(0), '');
});

test('fmtConversations: unread mark, type, ref with topic and preview', () => {
  const out = f.fmtConversations([
    { group: 'space/S1', topic: 'T1', type: 'space', unread: true, time: t0, name: 'Team', preview: 'hi' },
    { group: 'dm/D1', topic: '', type: 'dm', unread: false, time: 0, name: 'Bob', preview: '' },
  ]);
  assert.match(out, /^# Recent conversations \(2, newest first\)/);
  assert.match(out, /- 🔴 unread \[space\] \*\*Team\*\* · 2026-01-02 03:04 · `space\/S1 topic=T1`\n {2}hi/);
  assert.match(out, /- \[dm\] \*\*Bob\*\* ·  · `dm\/D1`$/m);
});

test('fmtSpace: messages, reply summary, system lines, truncation', () => {
  const out = f.fmtSpace({
    name: 'Team', url: 'https://chat.google.com/app/chat/S1', topics: [
      { topic: 'T1', replies: 3, unreadReplies: 1, lastReply: 'Mon', system: '', messages: [msg({ text: 'x'.repeat(20), self: true, links: ['https://example.com'], attachments: ['a.pdf'] })] },
      { topic: 'T2', replies: 0, system: 'Space update: renamed', messages: [msg({ text: '' })] },
    ],
  }, { maxChars: 5 });
  assert.match(out, /^# Team\nhttps:\/\/chat\.google\.com\/app\/chat\/S1/);
  assert.match(out, /\*\*Alice Example\*\* \(me\) · 2026-01-02 03:04 · id=m1\n> xxxxx \.\.\. \(15 more chars\)/);
  assert.match(out, /🔗 https:\/\/example\.com\n📎 a\.pdf/);
  assert.match(out, /↳ 3 replies \(1 unread\) · last Mon · topic=T1/);
  assert.match(out, /_Space update: renamed_/);
});

test('fmtThread: quotes multi-line text and marks empty text', () => {
  const out = f.fmtThread({ name: 'Team', url: 'u', messages: [msg({ text: 'a\nb' }), msg({ id: 'm2', text: '' })] });
  assert.match(out, /^# Team \(thread\)\nu/);
  assert.match(out, /> a\n> b/);
  assert.match(out, /id=m2\n> \(no text\)/);
});
