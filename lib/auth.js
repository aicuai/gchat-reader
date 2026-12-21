// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Request and response signing between the daemon and its clients.
// The shared key (in daemon.json, readable only by you) is never sent over the socket. Each request carries an HMAC
// of the method, path, a fresh nonce, a timestamp and the body hash. The daemon signs its response with the same key
// and nonce, so a client can tell the real daemon from another program that happens to hold the port.
const crypto = require('crypto');

const MAX_BODY = 64 * 1024;       // largest request body the daemon accepts (bytes)
const MAX_SKEW_MS = 60 * 1000;    // how far the request timestamp may be from the daemon's clock
const NONCE_RE = /^[0-9a-f]{32}$/;

const sha256 = s => crypto.createHash('sha256').update(s || '').digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', String(key)).update(s).digest('hex');

function requestSig(key, { method, path, nonce, time, body }) {
  return hmac(key, ['req', method, path, nonce, time, sha256(body)].join('\n'));
}
function responseSig(key, { nonce, status, body }) {
  return hmac(key, ['res', nonce, status, sha256(body)].join('\n'));
}

// Constant-time string comparison. Different lengths return false without leaking where they differ.
function safeEqual(a, b) {
  const x = Buffer.from(String(a == null ? '' : a)), y = Buffer.from(String(b == null ? '' : b));
  if (x.length !== y.length) { crypto.timingSafeEqual(x, x); return false; }
  return crypto.timingSafeEqual(x, y);
}

// Headers for one signed request. Returns { nonce, headers }.
function signRequest(key, { method, path, body = '', now = Date.now() }) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const time = String(now);
  return { nonce, headers: { 'X-Gchat-Nonce': nonce, 'X-Gchat-Time': time, 'X-Gchat-Sig': requestSig(key, { method, path, nonce, time, body }) } };
}

// Checks a request on the daemon side. seen is a Map(nonce -> time) used to refuse replays.
// Returns '' when valid, otherwise a short reason (for the daemon log; the client only gets "forbidden").
function verifyRequest(key, { method, path, headers, body, seen, now = Date.now() }) {
  const nonce = String(headers['x-gchat-nonce'] || '');
  const time = String(headers['x-gchat-time'] || '');
  if (!NONCE_RE.test(nonce)) return 'bad nonce';
  if (!/^\d{1,16}$/.test(time) || Math.abs(now - Number(time)) > MAX_SKEW_MS) return 'stale or bad timestamp';
  if (!safeEqual(headers['x-gchat-sig'], requestSig(key, { method, path, nonce, time, body }))) return 'bad signature';
  if (seen) {
    for (const [n, t] of seen) if (now - t > 2 * MAX_SKEW_MS) seen.delete(n);
    if (seen.has(nonce)) return 'replayed nonce';
    seen.set(nonce, now);
  }
  return '';
}

module.exports = { MAX_BODY, MAX_SKEW_MS, sha256, requestSig, responseSig, safeEqual, signRequest, verifyRequest };
