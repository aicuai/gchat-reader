// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// node monitor-events.js : for the Claude Code Monitor tool.
//   Every 5 seconds, reads only what was appended to <dataDir>/inbox/YYYY-MM-DD.md (written by watch.js and patrol.js),
//   and prints ONE line only in these cases. That line wakes the Claude session. Otherwise it stays silent
//   (no Claude usage, no cost).
//   1) a heading containing ⚠ (possible secret, patrol failures, possible blindness)
//   2) COMMAND: my own post in a space with role "command" whose text does not start with config "botPrefix"
//      (a space where you write instructions to Claude; botPrefix marks Claude's own posts)
//   3) NEW: someone else's post in a space with role "watch" (thread replies included)
//   Starts reading from the current end of the file (past entries are not printed). On a new day, reads the new file
//   from the beginning.
const fs = require('fs'), path = require('path');
const { load } = require('./lib/config');
const CONFIG = load();
const INBOX = path.join(CONFIG.dataDir, 'inbox');
const ROLE = Object.fromEntries(CONFIG.spaces.map(s => [s.name, s.role || 'watch']));
const day = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
let cur = day();
let file = path.join(INBOX, `${cur}.md`);
let pos = fs.existsSync(file) ? fs.statSync(file).size : 0;
let carry = '';

// Heading: ### <time> · <sender>[ (me)] · <space name>[ · thread topic=<id>]
function judge(block) {
  const lines = block.split(/\r?\n/);
  const h = lines[0];
  const seg = h.slice(4).split(' · ');
  const time = seg[0] || '';
  const self = (seg[1] || '').endsWith(' (me)');
  const space = (seg[2] || '').trim();
  const body = lines.filter((l) => l.startsWith('> ')).map((l) => l.slice(2)).join(' ').trim();
  const short = body.replace(/\s+/g, ' ').slice(0, 80);
  if (h.includes('⚠')) return `⚠ | ${h.slice(4, 120)}`;
  if (self && ROLE[space] === 'command' && !(CONFIG.botPrefix && body.startsWith(CONFIG.botPrefix))) return `COMMAND | ${space} ${time} | ${short}`;
  if (!self && ROLE[space] === 'watch') return `NEW | ${space}${seg[3] ? ' (thread)' : ''} | ${time} ${seg[1] || ''} | ${short}`;
  return null;
}
function tick() {
  const d = day();
  if (d !== cur) { cur = d; file = path.join(INBOX, `${cur}.md`); pos = 0; carry = ''; }
  if (!fs.existsSync(file)) return;
  const size = fs.statSync(file).size;
  if (size < pos) pos = 0;
  if (size === pos) return;
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(size - pos);
  fs.readSync(fd, buf, 0, buf.length, pos);
  fs.closeSync(fd);
  pos = size;
  const text = carry + buf.toString('utf8');
  const parts = text.split(/\n(?=### )/);
  carry = parts.pop();            // the last block may still be being written; keep it for the next tick
  for (const p of parts) { if (!p.startsWith('### ')) continue; const r = judge(p); if (r) console.log(r); }
}
// Judge the last (possibly incomplete) block too, once it has not grown for 20 seconds
let lastCarry = '', same = 0;
if (require.main === module) setInterval(() => {
  try {
    tick();
    // Once the tail has not grown for 20 s, judge it if it is an entry and drop it either way. Dropping a tail that is
    // not an entry (no "### " heading) keeps carry from growing without bound.
    if (carry && carry === lastCarry) { if (++same >= 4) { if (carry.startsWith('### ')) { const r = judge(carry); if (r) console.log(r); } carry = ''; same = 0; } }
    else { lastCarry = carry; same = 0; }
  } catch (e) { console.log(`watcher read error | ${e.message.slice(0, 80)}`); }
}, 5000);
module.exports = { judge };

