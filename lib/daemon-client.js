// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Client for the reader daemon (daemon.js). Starts the daemon if it is not running.
// Requests are signed with the key from daemon.json and the daemon's replies are checked (lib/auth.js), so the key
// never leaves this process and a program that is not our daemon cannot answer in its place.
// Error codes on rejected promises:
//   NODAEMON ... no daemon.json, or nothing listens on the port (we start the daemon)
//   AUTH     ... something on the port refused our signature (stale daemon.json or another program; we do not start
//                a second daemon)
//   IMPOSTOR ... the reply was not signed with our key (another program holds the port)
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const auth = require('./auth');
const cfg = require('./config').load();

const STATE_DIR = cfg.stateDir;
const STATE_FILE = path.join(STATE_DIR, 'daemon.json');
const LOG_FILE = path.join(STATE_DIR, 'daemon.log');
const DAEMON = path.join(__dirname, '..', 'daemon.js');

function readState(file = STATE_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

const fail = (message, code) => Object.assign(new Error(message), { code });

// state: { port, key } (default: daemon.json). host is only for tests.
function call(name, body = {}, { timeout = 180000, state = readState(), host = '127.0.0.1' } = {}) {
  const s = state;
  if (!s || !s.port || !s.key) return Promise.reject(fail('Daemon is not running', 'NODAEMON'));
  const method = name === 'health' ? 'GET' : 'POST';
  const reqPath = '/' + name;
  const data = method === 'GET' ? '' : JSON.stringify(body);
  const { nonce, headers } = auth.signRequest(s.key, { method, path: reqPath, body: data });
  return new Promise((resolve, reject) => {
    const req = http.request({
      host, port: s.port, path: reqPath, method, timeout,
      headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', d => { raw += d; });
      res.on('end', () => {
        if (res.statusCode === 403) {
          return reject(fail(`Something on 127.0.0.1:${s.port} refused our key. Another daemon or program may be using the port; run "node cli.js stop", or set GCHAT_PORT to a free port`, 'AUTH'));
        }
        if (!auth.safeEqual(res.headers['x-gchat-sig'], auth.responseSig(s.key, { nonce, status: res.statusCode, body: raw }))) {
          return reject(fail(`The program on 127.0.0.1:${s.port} is not the gchat-reader daemon (its reply is not signed). Stop it, or set GCHAT_PORT to a free port`, 'IMPOSTOR'));
        }
        let j; try { j = JSON.parse(raw); } catch { return reject(fail('Cannot parse the daemon response', 'FAIL')); }
        if (res.statusCode !== 200) return reject(fail(j.error || `HTTP ${res.statusCode}`, 'FAIL'));
        resolve(name === 'health' || name === 'stop' ? j : j.result);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Daemon response timed out')));
    req.on('error', e => reject(Object.assign(e, { code: e.code === 'ECONNREFUSED' ? 'NODAEMON' : e.code })));
    req.end(data);
  });
}

async function ensureDaemon() {
  try { await call('health', {}, { timeout: 3000 }); return; } catch (e) { if (e.code !== 'NODAEMON' && e.code !== 'ECONNRESET') throw e; }
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const log = fs.openSync(LOG_FILE, 'a');
  spawn(process.execPath, [DAEMON], { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  fs.closeSync(log);
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250));
    try { await call('health', {}, { timeout: 2000 }); return; } catch (e) { if (e.code === 'AUTH' || e.code === 'IMPOSTOR') throw e; }
  }
  throw new Error(`Could not start the daemon (log: ${LOG_FILE})`);
}

// Make sure the daemon is up, then send the request
async function request(name, body) {
  await ensureDaemon();
  return call(name, body);
}

// One-line status, for "node cli.js status" and "node daemon.js --status"
async function status() {
  try {
    const h = await call('health', {}, { timeout: 5000 });
    const t = h.tab; // reading tab (lib/recycle.js); absent from daemons before 1.1.0
    const tab = t ? `; tab: JS heap ${t.heapMb == null ? '?' : t.heapMb} MB, ${t.reads} reads, ${t.ageMin} min old, replaced ${t.recycled}x` : '';
    return `running (pid ${h.pid}, exits in ${Math.round(h.idleLeftMs / 60000)} min, browser ${h.browser ? 'up' : 'not started'}${tab})`;
  } catch (e) {
    return e.code === 'AUTH' || e.code === 'IMPOSTOR' ? `unknown: ${e.message}` : 'stopped';
  }
}

// Ask the daemon to stop (it closes its browser). For "node cli.js stop" and "node daemon.js --stop"
async function stop() {
  if (!readState()) return 'stopped';
  try { await call('stop', {}, { timeout: 15000 }); return 'stopped now'; } catch { return 'stopped'; }
}

module.exports = { STATE_FILE, LOG_FILE, readState, call, request, status, stop };
