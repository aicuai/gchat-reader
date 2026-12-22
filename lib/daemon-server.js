// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// HTTP part of the reader daemon, without the browser, so it can be tested on its own (test/daemon.test.js).
// - Listens where daemon.js tells it to (127.0.0.1 only).
// - Every request must be signed with the key (lib/auth.js); anything else gets 403 and no data.
// - Request bodies larger than MAX_BODY are refused with 413.
const http = require('http');
const auth = require('./auth');

// routes: { name: async body => result }. health: () => object. onStop: () => void (called after the reply is sent).
function createDaemonServer({ key, routes = {}, health = () => ({}), onStop = () => {}, onRequest = () => {}, maxBody = auth.MAX_BODY, log = () => {} }) {
  const seen = new Map();
  let queue = Promise.resolve();
  const serial = fn => { const r = queue.then(fn, fn); queue = r.catch(() => {}); return r; }; // one request at a time (single tab)

  return http.createServer((req, res) => {
    const nonce = String(req.headers['x-gchat-nonce'] || '');
    let authed = false, done = false;
    const send = (code, obj, after) => {
      if (done) return;
      done = true;
      const body = JSON.stringify(obj);
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) };
      if (authed) headers['X-Gchat-Sig'] = auth.responseSig(key, { nonce, status: code, body });
      res.writeHead(code, headers);
      res.end(body, after);
    };
    const tooBig = () => { send(413, { error: 'request body too large' }, () => req.destroy()); };

    if (+req.headers['content-length'] > maxBody) return tooBig();
    const chunks = [];
    let size = 0;
    req.on('data', d => {
      if (done) return;
      size += d.length;
      if (size > maxBody) return tooBig();
      chunks.push(d);
    });
    req.on('end', async () => {
      if (done) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      const path = req.url || '';
      const why = auth.verifyRequest(key, { method: req.method, path, headers: req.headers, body: raw, seen });
      if (why) { log(`refused ${req.method} ${path.slice(0, 40)}: ${why}`); return send(403, { error: 'forbidden' }); }
      authed = true;
      onRequest();
      const name = path.replace(/^\//, '');
      if (name === 'health' && req.method === 'GET') return send(200, health());
      if (name === 'stop' && req.method === 'POST') return send(200, { ok: true }, () => onStop());
      const fn = Object.prototype.hasOwnProperty.call(routes, name) ? routes[name] : null;
      if (!fn || req.method !== 'POST') return send(404, { error: 'not found' });
      let body;
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'request body is not valid JSON' }); }
      try { send(200, { result: await serial(() => fn(body)) }); }
      catch (e) { send(500, { error: e.message }); }
    });
  });
}

module.exports = { createDaemonServer };
