// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Command line (reads go through the daemon, which is started if needed)
//   node cli.js list                          ... recent conversations (with unread marks)
//   node cli.js space <space/ID or URL> [n]   ... recent topics of a space
//   node cli.js thread <space/ID> <topicID>   ... all messages of a thread (a thread URL alone also works)
//   node daemon.js --status / --stop          ... check / stop the daemon
const daemon = require('./lib/daemon-client');
const f = require('./lib/format');
const { mask } = require('./lib/mask'); // mask secrets in the output

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === 'list') console.log(mask(f.fmtConversations(await daemon.request('list', {}))));
    else if (cmd === 'space') console.log(mask(f.fmtSpace(await daemon.request('space', { space: a, topics: +b || 20 }))));
    else if (cmd === 'thread') console.log(mask(f.fmtThread(await daemon.request('thread', { space: a, topic: b }))));
    else { console.log('usage: node cli.js list | space <ID> [n] | thread <ID> <topic>'); }
  } catch (e) {
    console.error(e.message); process.exitCode = 1;
  }
})();

