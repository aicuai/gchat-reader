// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// When to replace the daemon's reading tab with a fresh one.
//
// Why: the daemon keeps ONE Chat tab open and moves between spaces with history.pushState (about 1-2 s instead of a
// 10 s reload). A long-lived single-page app like Google Chat keeps growing in the browser's renderer process
// (not in Node). The daemon only exits after GCHAT_IDLE_MIN without requests, so with patrol running every
// 10 minutes the same tab would otherwise stay open for days.
//
// Recycling costs nothing for the login: the session lives in the browser profile (cookies), which the new tab
// shares. The only cost is one full page load (about 10 s) on the next read.
//
// The main trigger is the tab's JavaScript heap (measured with page.metrics() before each read). Reads and age are
// backstops for growth the JS heap does not show (DOM, images, renderer caches). 0 turns a trigger off.
//   GCHAT_RECYCLE_HEAP_MB ... JS heap of the tab (default 400)
//   GCHAT_RECYCLE_READS   ... number of reads in the same tab (default 300)
//   GCHAT_RECYCLE_MIN     ... age of the tab in minutes (default 360)
const DEFAULTS = { heapMb: 400, reads: 300, minutes: 360 };
const MB = 1024 * 1024;

function num(v, d) {
  if (v === undefined || v === null || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
}

// Limits from the environment, then config.json ("recycle": { "heapMb", "reads", "minutes" }), then the defaults.
function limits(env = process.env, cfg = {}) {
  const c = cfg.recycle || {};
  return {
    heapMb: num(env.GCHAT_RECYCLE_HEAP_MB, num(c.heapMb, DEFAULTS.heapMb)),
    reads: num(env.GCHAT_RECYCLE_READS, num(c.reads, DEFAULTS.reads)),
    minutes: num(env.GCHAT_RECYCLE_MIN, num(c.minutes, DEFAULTS.minutes)),
  };
}

// Returns '' to keep the tab, otherwise a short reason for the daemon log.
// heapBytes may be null when it could not be measured; then only reads and age count.
function reason({ heapBytes = null, reads = 0, ageMs = 0 }, lim) {
  if (lim.heapMb && heapBytes != null && heapBytes >= lim.heapMb * MB) return `JS heap ${Math.round(heapBytes / MB)} MB >= ${lim.heapMb} MB`;
  if (lim.reads && reads >= lim.reads) return `${reads} reads >= ${lim.reads}`;
  if (lim.minutes && ageMs >= lim.minutes * 60000) return `open ${Math.round(ageMs / 60000)} min >= ${lim.minutes} min`;
  return '';
}

module.exports = { DEFAULTS, limits, reason, MB };
