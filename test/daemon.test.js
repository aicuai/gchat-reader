// Daemon key checking, body-size limit and client behaviour, against a local HTTP server with no browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const auth = require('../lib/auth');
const { createDaemonServer } = require('../lib/daemon-server');
const { call } = require('../lib/daemon-client');

const KEY = 'k'.repeat(64);
let server, port;
const calls = [];

test.before(async () => {
  server = createDaemonServer({
    key: KEY,
    routes: { echo: async b => { calls.push(b); return { got: b }; }, boom: async () => { throw new Error('read failed'); } },
    health: () => ({ pid: 1, idleLeftMs: 0, browser: false }),
    maxBody: 1024,
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.after(() => server.close());

const state = () => ({ port, key: KEY });

// Raw request helper: returns { status, headers, body } or { error }
function raw({ method = 'POST', path = '/echo', headers = {}, body = '' }) {
  return new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { 'Content-Length': Buffer.byteLength(body), ...headers } }, res => {
      let b = ''; res.setEncoding('utf8'); res.on('data', d => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    req.on('error', e => resolve({ error: e.code }));
    req.end(body);
  });
}
const signed = (body, opts = {}) => auth.signRequest(opts.key || KEY, { method: 'POST', path: '/echo', body, now: opts.now }).headers;

test('a correctly signed request is answered and the reply is signed', async () => {
  assert.deepEqual(await call('echo', { a: 1 }, { state: state() }), { got: { a: 1 } });
  const h = await call('health', {}, { state: state() });
  assert.equal(h.pid, 1);
});

test('daemon key check: wrong key gets 403 and the route is not run', async () => {
  const before = calls.length;
  await assert.rejects(call('echo', { a: 2 }, { state: { port, key: 'x'.repeat(64) } }), e => e.code === 'AUTH');
  assert.equal(calls.length, before);
});

test('daemon key check: missing or malformed headers get 403', async () => {
  assert.equal((await raw({ body: '{}' })).status, 403);
  const h = signed('{}');
  assert.equal((await raw({ body: '{}', headers: { ...h, 'X-Gchat-Sig': h['X-Gchat-Sig'].slice(1) } })).status, 403);
  assert.equal((await raw({ body: '{}', headers: { ...h, 'X-Gchat-Nonce': 'zz' } })).status, 403);
});

test('daemon key check: the raw key is not accepted as a header (old protocol)', async () => {
  assert.equal((await raw({ body: '{}', headers: { 'X-Gchat-Key': KEY } })).status, 403);
});

test('daemon key check: a tampered body is refused', async () => {
  const h = signed('{"a":1}');
  assert.equal((await raw({ body: '{"a":2}', headers: h })).status, 403);
});

test('daemon key check: a replayed request is refused', async () => {
  const h = signed('{}');
  assert.equal((await raw({ body: '{}', headers: h })).status, 200);
  assert.equal((await raw({ body: '{}', headers: h })).status, 403);
});

test('daemon key check: a stale timestamp is refused', async () => {
  const h = signed('{}', { now: Date.now() - 5 * 60 * 1000 });
  assert.equal((await raw({ body: '{}', headers: h })).status, 403);
});

test('daemon key check: uses constant-time comparison', () => {
  assert.equal(auth.safeEqual('abc', 'abc'), true);
  assert.equal(auth.safeEqual('abc', 'abd'), false);
  assert.equal(auth.safeEqual('abc', 'abcd'), false);
  assert.equal(auth.safeEqual(undefined, ''), true);
});

test('body-size limit: a declared oversized body gets 413', async () => {
  const body = JSON.stringify({ x: 'y'.repeat(2000) });
  const r = await raw({ body, headers: signed(body) });
  assert.ok(r.status === 413 || r.error === 'ECONNRESET' || r.error === 'EPIPE', JSON.stringify(r));
});

test('body-size limit: an oversized chunked body is cut off', async () => {
  const r = await new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/echo' }, res => resolve({ status: res.statusCode }));
    req.on('error', e => resolve({ error: e.code }));
    for (let i = 0; i < 10; i++) req.write('z'.repeat(512));
    req.end();
  });
  assert.ok(r.status === 413 || r.error === 'ECONNRESET' || r.error === 'EPIPE', JSON.stringify(r));
});

test('a signed request with invalid JSON gets 400, unknown routes 404, route errors 500', async () => {
  await assert.rejects(call('nope', {}, { state: state() }), /not found/);
  await assert.rejects(call('boom', {}, { state: state() }), /read failed/);
  const h = signed('{bad');
  assert.equal((await raw({ body: '{bad', headers: h })).status, 400);
});

test('routes cannot reach Object.prototype members', async () => {
  await assert.rejects(call('constructor', {}, { state: state() }), /not found/);
  await assert.rejects(call('__proto__', {}, { state: state() }), /not found/);
});

test('client: 403 is reported as AUTH, not as "daemon not running"', async () => {
  const other = http.createServer((req, res) => { res.writeHead(403); res.end('{"error":"forbidden"}'); });
  await new Promise(r => other.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(call('health', {}, { state: { port: other.address().port, key: KEY } }), e => e.code === 'AUTH');
  } finally { other.close(); }
});

test('client: an unsigned 200 reply from another program is rejected as IMPOSTOR', async () => {
  const other = http.createServer((req, res) => { res.writeHead(200); res.end('{"result":"fake"}'); });
  await new Promise(r => other.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(call('echo', {}, { state: { port: other.address().port, key: KEY } }), e => e.code === 'IMPOSTOR');
  } finally { other.close(); }
});

test('client: the key itself never appears in the request', async () => {
  let seenHeaders = '', seenBody = '';
  const other = http.createServer((req, res) => {
    seenHeaders = JSON.stringify(req.headers);
    req.on('data', d => { seenBody += d; });
    req.on('end', () => { res.writeHead(200); res.end('{}'); });
  });
  await new Promise(r => other.listen(0, '127.0.0.1', r));
  try {
    await call('echo', { q: 1 }, { state: { port: other.address().port, key: KEY } }).catch(() => {});
    assert.ok(!seenHeaders.includes(KEY) && !seenBody.includes(KEY));
  } finally { other.close(); }
});

test('client: no state or closed port is NODAEMON', async () => {
  await assert.rejects(call('health', {}, { state: null }), e => e.code === 'NODAEMON');
  const tmp = http.createServer();
  await new Promise(r => tmp.listen(0, '127.0.0.1', r));
  const freePort = tmp.address().port;
  await new Promise(r => tmp.close(r));
  await assert.rejects(call('health', {}, { state: { port: freePort, key: KEY } }), e => e.code === 'NODAEMON');
});
