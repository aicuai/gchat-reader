// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Command line (reads go through the daemon, which is started if needed)
//   node cli.js list                          ... recent conversations (with unread marks)
//   node cli.js space <space/ID or URL> [n]   ... recent topics of a space
//   node cli.js thread <space/ID> <topicID>   ... all messages of a thread (a thread URL alone also works)
//   node cli.js status                        ... is the daemon running?
//   node cli.js stop                          ... stop the daemon and its headless browser
const daemon = require('./lib/daemon-client');
const f = require('./lib/format');
const { mask } = require('./lib/mask'); // mask secrets in the output

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  try {
    if (cmd === 'list') console.log(mask(f.fmtConversations(await daemon.request('list', {}))));
    else if (cmd === 'space') console.log(mask(f.fmtSpace(await daemon.request('space', { space: a, topics: +b || 20 }))));
    else if (cmd === 'thread') console.log(mask(f.fmtThread(await daemon.request('thread', { space: a, topic: b }))));
    else if (cmd === 'status') console.log(await daemon.status());
    else if (cmd === 'stop') console.log(await daemon.stop());
    else { console.log('usage: node cli.js list | space <ID> [n] | thread <ID> <topic> | status | stop'); }
  } catch (e) {
    console.error(e.message); process.exitCode = 1;
  }
})();

