// When the reading tab is replaced (lib/recycle.js) and how (lib/tab.js), with a fake browser: no login, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { limits, reason, DEFAULTS, MB } = require('../lib/recycle');
const { createTabKeeper } = require('../lib/tab');

test('limits: defaults, config "recycle", environment wins, 0 turns a trigger off, junk is ignored', () => {
  assert.deepEqual(limits({}, {}), DEFAULTS);
  assert.deepEqual(limits({}, { recycle: { heapMb: 250, reads: 50 } }), { heapMb: 250, reads: 50, minutes: DEFAULTS.minutes });
  assert.deepEqual(limits({ GCHAT_RECYCLE_HEAP_MB: '600', GCHAT_RECYCLE_READS: '0', GCHAT_RECYCLE_MIN: '30' }, { recycle: { heapMb: 250 } }), { heapMb: 600, reads: 0, minutes: 30 });
  assert.deepEqual(limits({ GCHAT_RECYCLE_HEAP_MB: 'lots', GCHAT_RECYCLE_READS: '-1' }, {}), DEFAULTS);
});

test('reason: JS heap is checked first; reads and age are backstops; unknown heap falls back to them', () => {
  const lim = { heapMb: 400, reads: 300, minutes: 360 };
  assert.equal(reason({ heapBytes: 100 * MB, reads: 10, ageMs: 60000 }, lim), '');
  assert.match(reason({ heapBytes: 401 * MB, reads: 10, ageMs: 0 }, lim), /JS heap 401 MB >= 400 MB/);
  assert.match(reason({ heapBytes: null, reads: 300, ageMs: 0 }, lim), /300 reads >= 300/);
  assert.match(reason({ heapBytes: null, reads: 0, ageMs: 361 * 60000 }, lim), /open 361 min >= 360 min/);
  assert.equal(reason({ heapBytes: 9999 * MB, reads: 9999, ageMs: 1e12 }, { heapMb: 0, reads: 0, minutes: 0 }), '', 'all off');
});

// Fake puppeteer objects that record what happened to them.
function fakeBrowser(events, { heap = () => 10 * MB } = {}) {
  let n = 0;
  const b = {
    connected: true,
    async newPage() {
      const id = ++n; events.push(`open ${id}`);
      const p = { id, closed: false, listeners: 0, isClosed: () => p.closed, on: () => { p.listeners++; }, metrics: async () => ({ JSHeapUsedSize: heap(id) }), close: async () => { p.closed = true; events.push(`close ${id}`); } };
      return p;
    },
    async disconnect() { b.connected = false; events.push('disconnect'); },
    async close() { b.connected = false; events.push('browser close'); },
  };
  return b;
}

test('the same tab is reused while it is small', async () => {
  const ev = [];
  const keeper = createTabKeeper({ launch: async () => fakeBrowser(ev), limits: { heapMb: 400, reads: 0, minutes: 0 } });
  const a = await keeper.get(), b = await keeper.get(), c = await keeper.get();
  assert.equal(a, b); assert.equal(b, c);
  assert.deepEqual(ev, ['open 1']);
  assert.equal(a.listeners, 1, 'one dialog handler per tab, not per read');
  assert.equal(keeper.stats().reads, 3);
});

test('a tab over the JS heap limit is replaced: new tab first, then the old one is closed', async () => {
  const ev = []; const logs = [];
  let big = false;
  const keeper = createTabKeeper({ launch: async () => fakeBrowser(ev, { heap: id => (big && id === 1 ? 500 * MB : 20 * MB) }), limits: { heapMb: 400, reads: 0, minutes: 0 }, log: s => logs.push(s) });
  const first = await keeper.get();
  big = true;
  const second = await keeper.get();
  assert.notEqual(first, second);
  assert.deepEqual(ev, ['open 1', 'open 2', 'close 1']);
  assert.equal(first.closed, true);
  assert.match(logs[0], /reading tab replaced \(JS heap 500 MB >= 400 MB\)/);
  const s = keeper.stats();
  assert.equal(s.recycled, 1); assert.equal(s.reads, 1);
  assert.match(s.lastRecycle, /JS heap 500 MB/);
});

test('read count and age limits replace the tab too', async () => {
  const ev = []; let t = 0;
  const keeper = createTabKeeper({ launch: async () => fakeBrowser(ev), limits: { heapMb: 0, reads: 2, minutes: 60 }, now: () => t });
  await keeper.get(); await keeper.get();           // 2 reads in tab 1
  await keeper.get();                                // 2 >= 2 -> tab 2
  t += 61 * 60000;
  await keeper.get();                                // tab 2 is 61 min old -> tab 3
  assert.deepEqual(ev, ['open 1', 'open 2', 'close 1', 'open 3', 'close 2']);
  assert.equal(keeper.stats().recycled, 2);
});

test('a closed or crashed tab is reopened on the same connection (no second connection)', async () => {
  const ev = []; let launches = 0;
  const keeper = createTabKeeper({ launch: async () => { launches++; return fakeBrowser(ev); }, limits: { heapMb: 0, reads: 0, minutes: 0 } });
  const p = await keeper.get();
  p.closed = true;
  await keeper.get();
  assert.equal(launches, 1);
  assert.deepEqual(ev, ['open 1', 'open 2']);
});

test('a lost connection is disconnected explicitly before connecting again', async () => {
  const ev = []; const browsers = [];
  const keeper = createTabKeeper({ launch: async () => { const b = fakeBrowser(ev); browsers.push(b); return b; }, limits: { heapMb: 0, reads: 0, minutes: 0 } });
  await keeper.get();
  browsers[0].connected = false;                      // e.g. the browser restarted
  await keeper.get();
  assert.equal(browsers.length, 2);
  assert.deepEqual(ev, ['open 1', 'disconnect', 'open 1']);
});

test('a heap that cannot be measured does not stop the read', async () => {
  const ev = [];
  const keeper = createTabKeeper({ launch: async () => { const b = fakeBrowser(ev); const np = b.newPage; b.newPage = async () => { const p = await np(); p.metrics = async () => { throw new Error('Target closed'); }; return p; }; return b; }, limits: { heapMb: 1, reads: 0, minutes: 0 } });
  const a = await keeper.get(), b = await keeper.get();
  assert.equal(a, b);
  assert.equal(keeper.stats().heapMb, null);
});

test('close closes the browser, and stats is empty afterwards', async () => {
  const ev = [];
  const keeper = createTabKeeper({ launch: async () => fakeBrowser(ev), limits: { heapMb: 0, reads: 0, minutes: 0 } });
  await keeper.get();
  await keeper.close();
  assert.deepEqual(ev, ['open 1', 'browser close']);
  assert.equal(keeper.stats(), null);
});
