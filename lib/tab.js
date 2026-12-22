// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Keeps the one reading tab of the daemon: opens it, replaces it when it has grown too much (lib/recycle.js), and
// reconnects when the browser connection is lost. The browser is injected (launch), so this is tested with fakes.
//
// Memory notes (see README "Long runs and memory"):
// - Growth happens in the browser's renderer process, not in Node. Closing the tab gives that memory back; the
//   login is kept because it lives in the profile, which every tab shares.
// - A new tab is opened BEFORE the old one is closed: closing the last tab could end a headless browser.
// - When the connection is lost, the old Browser object is disconnected explicitly before connecting again, so
//   stale connections do not pile up in the daemon.
const recycle = require('./recycle');

function createTabKeeper({ launch, limits = recycle.limits(), now = Date.now, log = () => {} }) {
  let browser = null, page = null;
  let tab = { openedAt: 0, reads: 0, heapBytes: null };
  const replaced = { count: 0, last: '' };

  async function open() {
    const p = await browser.newPage();
    // If the compose box holds a draft, reloading shows a "Leave page?" dialog and blocks. Chat keeps the draft, so accept it.
    p.on('dialog', d => d.accept().catch(() => {}));
    tab = { openedAt: now(), reads: 0, heapBytes: null };
    return p;
  }

  // JS heap of the tab in bytes, or null when it cannot be measured (the read goes on either way).
  async function heapOf(p) {
    try { const m = await p.metrics(); return Number.isFinite(m.JSHeapUsedSize) ? m.JSHeapUsedSize : null; } catch { return null; }
  }

  // The tab to read with. Counts one read.
  async function get() {
    if (browser && browser.connected) {
      if (page && !page.isClosed()) {
        tab.heapBytes = await heapOf(page);
        const why = recycle.reason({ heapBytes: tab.heapBytes, reads: tab.reads, ageMs: now() - tab.openedAt }, limits);
        if (why) {
          const old = page;
          page = await open();
          await old.close().catch(() => {});
          replaced.count++;
          replaced.last = `${new Date(now()).toISOString()} ${why}`;
          log(`reading tab replaced (${why})`);
        }
      } else {
        page = await open(); // the tab was closed or crashed; the browser connection is still fine
      }
    } else {
      if (browser) { const stale = browser; await Promise.resolve().then(() => stale.disconnect()).catch(() => {}); }
      browser = null; page = null;
      browser = await launch();
      page = await open();
    }
    tab.reads++;
    return page;
  }

  // Closes the browser (daemon shutdown, idle close).
  async function close() {
    const b = browser;
    browser = null; page = null;
    if (b) await b.close().catch(() => {});
  }

  // For the daemon's health reply and "node cli.js status".
  function stats() {
    if (!page) return null;
    return {
      heapMb: tab.heapBytes == null ? null : Math.round(tab.heapBytes / recycle.MB),
      reads: tab.reads,
      ageMin: Math.round((now() - tab.openedAt) / 60000),
      recycled: replaced.count,
      lastRecycle: replaced.last,
      limits,
    };
  }

  return { get, close, stats };
}

module.exports = { createTabKeeper };
