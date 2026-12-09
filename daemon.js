// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Reader daemon: keeps one headless browser running and serves read requests.
//   node daemon.js          ... start (normally started automatically by mcp-server.js, cli.js and watch.js)
//   node daemon.js --stop   ... stop
//   node daemon.js --status ... is it running?
// - Listens on 127.0.0.1 only and answers only requests carrying the key stored in daemon.json
// - Closes the browser and exits after 2 hours without requests (change with GCHAT_IDLE_MIN)
// - Read only. There is no endpoint that writes to Chat.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const chat = require('./lib/chat');
const { STATE_FILE, readState, call } = require('./lib/daemon-client');

const PORT = +process.env.GCHAT_PORT || 47821;
const IDLE_MS = (+process.env.GCHAT_IDLE_MIN || 120) * 60 * 1000;

async function control(cmd) {
  const s = readState();
  if (cmd === '--status') {
    try { const h = await call('health'); console.log(`running (pid ${h.pid}, exits in ${Math.round(h.idleLeftMs / 60000)} min, browser ${h.browser ? 'up' : 'not started'})`); }
    catch { console.log('stopped'); }
  } else if (cmd === '--stop') {
    if (!s) return console.log('stopped');
    try { await call('stop'); console.log('stopped now'); } catch { console.log('stopped'); }
  }
}

if (process.argv[2]) { control(process.argv[2]); return; }

const key = crypto.randomBytes(24).toString('hex');
let idleTimer = null, lastUsed = Date.now();
const touch = () => {
  lastUsed = Date.now();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => shutdown('idle timeout, exiting'), IDLE_MS);
};

// One request at a time (single tab)
let queue = Promise.resolve();
const serial = fn => (queue = queue.then(fn, fn));

const ROUTES = {
  list: b => chat.listConversations({ limit: b.limit }),
  space: b => chat.readSpace(b.space, { topics: b.topics }),
  thread: b => chat.readThread(b.space, b.topic),
};

let browserUp = false;
const server = http.createServer((req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
  if (req.headers['x-gchat-key'] !== key) return send(403, { error: 'forbidden' });
  const name = (req.url || '').replace(/^\//, '');
  let raw = '';
  req.on('data', d => { raw += d; });
  req.on('end', async () => {
    touch();
    if (name === 'health') return send(200, { pid: process.pid, idleLeftMs: IDLE_MS - (Date.now() - lastUsed), browser: browserUp });
    if (name === 'stop') { send(200, { ok: true }); return shutdown('stop requested, exiting'); }
    const fn = ROUTES[name];
    if (!fn || req.method !== 'POST') return send(404, { error: 'not found' });
    try {
      const body = raw ? JSON.parse(raw) : {};
      const result = await serial(() => fn(body));
      browserUp = true;
      send(200, { result });
    } catch (e) {
      send(500, { error: e.message });
    }
  });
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
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ port: PORT, key, pid: process.pid }), 'utf8');
  console.log(new Date().toISOString(), `started (127.0.0.1:${PORT}, pid ${process.pid})`);
  touch();
});
process.on('SIGINT', () => shutdown('Ctrl+C, exiting'));
process.on('SIGTERM', () => shutdown('terminated, exiting'));

