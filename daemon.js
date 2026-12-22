// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Reader daemon: keeps one headless browser running and serves read requests.
//   node daemon.js          ... start (normally started automatically by mcp-server.js, cli.js and watch.js)
//   node daemon.js --stop   ... stop (same as node cli.js stop)
//   node daemon.js --status ... is it running? (same as node cli.js status)
// - Listens on 127.0.0.1 only and answers only requests signed with the key stored in daemon.json (lib/auth.js)
// - Closes the browser and exits after 2 hours without requests (change with GCHAT_IDLE_MIN)
// - Read only. There is no endpoint that writes to Chat.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { STATE_FILE, readState, status, stop } = require('./lib/daemon-client');
const { createDaemonServer } = require('./lib/daemon-server');

const PORT = +process.env.GCHAT_PORT || 47821;
const IDLE_MS = (+process.env.GCHAT_IDLE_MIN || 120) * 60 * 1000;

if (process.argv[2] === '--status') { status().then(s => console.log(s)); return; }
if (process.argv[2] === '--stop') { stop().then(s => console.log(s)); return; }

const chat = require('./lib/chat');
const key = crypto.randomBytes(32).toString('hex');
let idleTimer = null, lastUsed = Date.now(), browserUp = false;
const touch = () => {
  lastUsed = Date.now();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => shutdown('idle timeout, exiting'), IDLE_MS);
};

const read = fn => async b => { const r = await fn(b); browserUp = true; return r; };
const server = createDaemonServer({
  key,
  routes: {
    list: read(b => chat.listConversations({ limit: b.limit })),
    space: read(b => chat.readSpace(b.space, { topics: b.topics })),
    thread: read(b => chat.readThread(b.space, b.topic)),
  },
  health: () => ({ pid: process.pid, idleLeftMs: IDLE_MS - (Date.now() - lastUsed), browser: browserUp, tab: chat.stats() }),
  onRequest: touch,
  onStop: () => shutdown('stop requested, exiting'),
  log: s => console.log(new Date().toISOString(), s),
});

async function shutdown(msg) {
  console.log(new Date().toISOString(), msg);
  server.close();
  await chat.close();
  const s = readState();
  if (s && s.pid === process.pid) fs.rmSync(STATE_FILE, { force: true });
  process.exit(0);
}

chat.setIdleClose(0);
server.on('error', e => {
  // If another daemon is already running, let callers use that one
  console.error(new Date().toISOString(), e.code === 'EADDRINUSE' ? `port ${PORT} is in use (a daemon is probably running already)` : e.message);
  process.exit(e.code === 'EADDRINUSE' ? 0 : 1);
});
server.listen(PORT, '127.0.0.1', () => {
  // The key file is readable by you only (on Windows, %LOCALAPPDATA% is already private to your account).
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true, mode: 0o700 });
  fs.rmSync(STATE_FILE, { force: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ port: PORT, key, pid: process.pid }), { encoding: 'utf8', mode: 0o600 });
  console.log(new Date().toISOString(), `started (127.0.0.1:${PORT}, pid ${process.pid})`);
  touch();
});
process.on('SIGINT', () => shutdown('Ctrl+C, exiting'));
process.on('SIGTERM', () => shutdown('terminated, exiting'));
