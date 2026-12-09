// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Client for the reader daemon (daemon.js). Starts the daemon if it is not running.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const cfg = require('./config').load();

const STATE_DIR = cfg.stateDir;
const STATE_FILE = path.join(STATE_DIR, 'daemon.json');
const LOG_FILE = path.join(STATE_DIR, 'daemon.log');
const DAEMON = path.join(__dirname, '..', 'daemon.js');

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return null; }
}

function call(name, body = {}, { timeout = 180000 } = {}) {
  const s = readState();
  if (!s) return Promise.reject(Object.assign(new Error('Daemon is not running'), { code: 'NODAEMON' }));
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: s.port, path: '/' + name, method: name === 'health' ? 'GET' : 'POST', timeout,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), 'X-Gchat-Key': s.key },
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', d => { raw += d; });
      res.on('end', () => {
        let j; try { j = JSON.parse(raw); } catch { return reject(new Error('Cannot parse the daemon response')); }
        if (res.statusCode !== 200) return reject(Object.assign(new Error(j.error || `HTTP ${res.statusCode}`), { code: res.statusCode === 403 ? 'NODAEMON' : 'FAIL' }));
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
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const log = fs.openSync(LOG_FILE, 'a');
  spawn(process.execPath, [DAEMON], { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  fs.closeSync(log);
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250));
    try { await call('health', {}, { timeout: 2000 }); return; } catch { /* not yet */ }
  }
  throw new Error(`Could not start the daemon (log: ${LOG_FILE})`);
}

// Make sure the daemon is up, then send the request
async function request(name, body) {
  await ensureDaemon();
  return call(name, body);
}

module.exports = { STATE_FILE, LOG_FILE, readState, call, request };

