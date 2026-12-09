// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// node patrol-loop.js [--every 10] [--hours 9-22]
//   Just runs patrol.js every N minutes (minimum 5). It never calls Claude.
//   Waking Claude with cron or /loop makes it re-read the whole (long) conversation every time, so cost keeps
//   piling up even when nothing is new. Watch with scripts only, and wake Claude only on change via
//   monitor-events.js.
//   Appends one result line to <dataDir>/logs/patrol-loop-YYYY-MM-DD.log.
//   --hours 9-22: patrol only during these hours; outside them, just wait.
//   To stop: create <dataDir>/state/patrol-loop.stop (checked before each run), or kill the process.
//   You may also run patrol.js directly from Task Scheduler / cron / launchd instead of this loop.
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { load } = require('./lib/config');
const CONFIG = load();
const ROOT = __dirname;
const i = process.argv.indexOf('--every');
const every = Math.max(5, Number(i >= 0 ? process.argv[i + 1] : 10)) * 60 * 1000;
const STOP = path.join(CONFIG.dataDir, 'state', 'patrol-loop.stop');
const LOGS = path.join(CONFIG.dataDir, 'logs');
fs.mkdirSync(LOGS, { recursive: true });
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hm: `${p(d.getHours())}:${p(d.getMinutes())}` }; };
const log = (s) => { const t = stamp(); fs.appendFileSync(path.join(LOGS, `patrol-loop-${t.day}.log`), `${t.hm} ${s}\n`); };
function once() {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'patrol.js')], { cwd: ROOT, encoding: 'utf8', timeout: 8 * 60 * 1000 });
  const out = ((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).filter(Boolean);
  log(`exit ${r.status} | ${out.slice(-3).join(' / ').slice(0, 400)}`);
}
const hi = process.argv.indexOf('--hours');
const [h0, h1] = hi >= 0 ? process.argv[hi + 1].split('-').map(Number) : [0, 24];
log(`start (every ${every / 60000} min, ${h0}:00-${h1}:00)`);
(function loop() {
  if (fs.existsSync(STOP)) { log('stop file found, exiting'); return; }
  const h = new Date().getHours();
  if (h >= h0 && h < h1) once();
  setTimeout(loop, every);
})();

