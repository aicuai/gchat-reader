// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Entry point of one patrol. Runs watch.js; on failure, classifies the error, recovers once, and runs it again.
//   node patrol.js                 ... one patrol (call it from patrol-loop.js or a scheduler, not from Claude)
//   node patrol.js --status        ... print the last patrol state (<dataDir>/state/health.json)
//   node patrol.js --check-blind [--now "YYYY-MM-DD HH:MM"] ... dry-run the blindness check only (writes nothing)
// Recovers from:
//   - daemon stopped / not answering -> stop it, clean up daemon.json and orphaned headless browsers, start it again
//   - corrupted seen.json            -> move it aside and restore seen.json.bak (or rebuild IDs from the inbox)
// Does not recover from: expired login (asks a human to run node login.js; does not retry)
// Alerts (3 failures in a row, possible secret, possible blindness) are written to the inbox as an entry
//   "### <time> · patrol · ⚠ ...". monitor-events.js picks them up. Nothing is written to Chat.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { load } = require('./lib/config');
const { mask } = require('./lib/mask');

const ROOT = __dirname;
const CONFIG = load();
const STATE = path.join(CONFIG.dataDir, 'state');
const INBOX = path.join(CONFIG.dataDir, 'inbox');
const SEEN = path.join(STATE, 'seen.json');
const HEALTH = path.join(STATE, 'health.json');
const LOG = path.join(STATE, 'watch.log');
const DAEMON_JSON = path.join(CONFIG.stateDir, 'daemon.json');
const PROFILE = CONFIG.profileDir;

const pad = n => String(n).padStart(2, '0');
const now = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
fs.mkdirSync(STATE, { recursive: true });
const log = line => fs.appendFileSync(LOG, `${now()} patrol: ${line}\n`, 'utf8');
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return dflt; } };
const writeJson = (f, o) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 2), 'utf8'); fs.renameSync(t, f); };

function runWatch() {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'watch.js')], { cwd: ROOT, encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const out = (r.stdout || '') + (r.stderr || '');
  return { ok: r.status === 0 && !r.error, out: r.error ? `${out}\n${r.error.message}` : out };
}

function classify(out) {
  if (/Login expired/.test(out)) return 'login';
  if (/seen\.json is corrupted/.test(out)) return 'seen';
  if (/daemon|could not connect|ECONN|timed out|ETIMEDOUT|Target closed|Session closed|Protocol error/i.test(out)) return 'daemon';
  return 'unknown';
}

const pidAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

// PIDs of the main process (no --type=) of headless browsers using this tool's profile (Windows only).
// Headed browsers (e.g. during login.js) and other profiles (your normal browser) are never touched.
function headlessPids() {
  if (process.platform !== 'win32') return [];
  const exe = CONFIG.browser === 'chrome' ? 'chrome.exe' : 'msedge.exe';
  const tag = path.basename(PROFILE).replace(/'/g, "''");
  const ps = `Get-CimInstance Win32_Process -Filter "Name='${exe}'" | Where-Object { $_.CommandLine -like '*${tag}*' -and $_.CommandLine -like '*--headless*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { $_.ProcessId }`;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  return (r.stdout || '').split(/\s+/).filter(Boolean).map(Number);
}
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const daemonStatus = () => (spawnSync(process.execPath, [path.join(ROOT, 'daemon.js'), '--status'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 }).stdout || '').trim();

// Recovery: ask the daemon to stop -> taskkill /F /T the headless browser -> remove DevToolsActivePort and daemon.json ->
// start the daemon again and wait up to 30 s for it to answer. Each step is one line in watch.log.
function fixDaemon() {
  const steps = [];
  const step = s => { steps.push(s); log(`recovery: ${s}`); };
  spawnSync(process.execPath, [path.join(ROOT, 'daemon.js'), '--stop'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  step('asked the daemon to stop');
  let pids = headlessPids();
  for (let round = 1; pids.length && round <= 2; round++) {
    const said = pids.map(pid => { const r = spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { encoding: 'utf8' }); return `${pid}:${r.status === 0 ? 'OK' : `exit ${r.status}`}`; });
    // A browser takes a few seconds to exit and stays in the process list meanwhile. Wait up to 10 s.
    let left = pids;
    for (let w = 0; w < 10 && left.length; w++) { sleepSync(1000); left = headlessPids(); }
    step(`taskkill /F /T headless browser (round ${round}: ${said.join(', ')}) -> left: ${left.length ? left.join(', ') : 'none'}`);
    pids = left;
  }
  // Leftovers can be zombies that no longer hold the profile. Clean up the marker files and restart anyway.
  if (pids.length) step(`processes ${pids.join(', ')} could not be stopped (possibly zombies); restarting anyway`);
  const port = path.join(PROFILE, 'DevToolsActivePort');
  if (fs.existsSync(port)) { fs.rmSync(port, { force: true }); step('removed DevToolsActivePort'); }
  const d = readJson(DAEMON_JSON, null);
  if (d && !pidAlive(d.pid)) { fs.rmSync(DAEMON_JSON, { force: true }); step(`removed orphaned daemon.json (pid ${d.pid})`); }
  const { spawn } = require('child_process');
  spawn(process.execPath, [path.join(ROOT, 'daemon.js')], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  let st = '';
  for (let i = 0; i < 30 && !/^running/.test(st); i++) { sleepSync(1000); st = daemonStatus(); }
  step(/^running/.test(st) ? `restarted the daemon (${st})` : `restarted the daemon but no answer within 30 s (${st || 'no answer'})`);
  return steps;
}

// Rebuild seen IDs from "### time · sender · space" headings and "id=..." lines in inbox/*.md
function fixSeen() {
  const stamp = now().replace(/[- :]/g, '').slice(0, 12);
  const broken = path.join(STATE, `seen.broken-${stamp}.json`);
  if (fs.existsSync(SEEN)) fs.renameSync(SEEN, broken);
  // First try the previous backup (watch.js keeps one on every save): no missed messages and almost no duplicates
  const bak = readJson(SEEN + '.bak', null);
  if (bak && bak.spaces) { writeJson(SEEN, bak); return [`moved the corrupted seen.json to ${path.basename(broken)}`, 'restored the previous backup (seen.json.bak)']; }
  const byName = Object.fromEntries(CONFIG.spaces.map(s => [s.name, s.space]));
  const state = { spaces: {} };
  let n = 0;
  for (const f of fs.existsSync(INBOX) ? fs.readdirSync(INBOX).filter(x => x.endsWith('.md')).sort() : []) {
    let space = null;
    for (const line of fs.readFileSync(path.join(INBOX, f), 'utf8').split(/\r?\n/)) {
      const h = line.match(/^### .+? · .+? · (.+?)(?: · |$)/);
      if (h) { space = byName[h[1].trim()] || null; continue; }
      const m = line.match(/^id=(\S+)/);
      if (m && space) { (state.spaces[space] ||= { ids: [], replies: {} }).ids.push(m[1]); n++; }
    }
  }
  writeJson(SEEN, state);
  return [`moved the corrupted seen.json to ${path.basename(broken)}`, `rebuilt from ${n} IDs in the inbox (reply counts start empty; some messages may be reported twice)`];
}

// Alert: write one entry to the inbox (monitor-events.js picks up headings containing ⚠). Never write secret values.
function notify(lines, what) {
  fs.mkdirSync(INBOX, { recursive: true });
  const body = lines.slice(1).map(l => '> ' + mask(l)).join('\n');
  fs.appendFileSync(path.join(INBOX, `${now().slice(0, 10)}.md`), `\n### ${now()} · patrol · ⚠ ${mask(lines[0])}\n${body}\n`, 'utf8');
  log(`alert (${what}) written to the inbox`);
}

// From watch.js output, pick new messages flagged with ⚠: heading, id, first line (already masked)
function flaggedItems(out) {
  return out.split(/\n(?=### )/).filter(b => /^### /.test(b) && /⚠ Looks like it contains a secret/.test(b)).map(b => {
    const head = (b.match(/^### (.+)$/m) || [])[1] || '';
    const id = (b.match(/^id=(\S+)/m) || [])[1] || '';
    const first = ((b.match(/^> (.*\S.*)$/m) || [])[1] || '').slice(0, 80);
    return { head, id, first };
  }).filter(x => x.id);
}

// -- Blindness check: if the watcher has not seen a single post of mine in the last BLIND_HOURS hours, alert once,
//   because reading is probably broken.
//   Why: when Google changes the Chat UI, the watcher keeps printing "nothing new" without any error
//   (this once went unnoticed for three days). If you watch a space where you post every day, not seeing your own
//   posts is a reliable sign that reading is broken. On weekends you may get one false alert; ignore it.
const BLIND_HOURS = +(CONFIG.blindHours || 24);
function latestSelfTime(extraText) {
  const re = /^### (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) · [^\n]* \(me\) · /gm;
  const texts = fs.existsSync(INBOX) ? fs.readdirSync(INBOX).filter(x => /^\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort().slice(-3).map(f => fs.readFileSync(path.join(INBOX, f), 'utf8')) : [];
  let best = '';
  for (const t of [...texts, extraText || '']) for (const m of t.matchAll(re)) if (m[1] > best) best = m[1];
  return best;
}
function blindCheck(h, nowMs, extraText) {
  const found = latestSelfTime(extraText);
  if (found && (!h.lastSelfSeen || found > h.lastSelfSeen)) h.lastSelfSeen = found;
  const last = h.lastSelfSeen || '';
  const lastMs = last ? new Date(last.replace(' ', 'T') + ':00').getTime() : 0;
  const hours = lastMs ? (nowMs - lastMs) / 3600000 : Infinity;
  const due = hours > BLIND_HOURS && (h.lastNotified || {}).blindFor !== (last || 'none');
  return { last, hours, due };
}
function blindLines(c) {
  return [
    `The watcher has not seen any post of mine for ${Number.isFinite(c.hours) ? Math.floor(c.hours) : '∞'} hours (last seen: ${c.last || 'never'})`,
    'Reading may be broken (the Chat UI may have changed).',
    'Check with node cli.js space <ID>; if it cannot read, fix the selectors in lib/chat.js.',
  ];
}

if (process.argv.includes('--status')) {
  console.log(JSON.stringify(readJson(HEALTH, { note: 'no patrol has run yet' }), null, 2));
  return;
}
if (process.argv.includes('--check-blind')) {
  const i = process.argv.indexOf('--now');
  const nowMs = i >= 0 ? new Date(process.argv[i + 1].replace(' ', 'T') + ':00').getTime() : Date.now();
  const h = JSON.parse(JSON.stringify(readJson(HEALTH, {})));
  const c = blindCheck(h, nowMs, '');
  console.log(`last post of mine seen: ${c.last || 'never'} (${Number.isFinite(c.hours) ? c.hours.toFixed(1) : '∞'} h ago) -> ${c.due ? 'would alert (dry run, not written)' : 'no alert'}`);
  if (c.due) console.log(blindLines(c).join('\n'));
  return;
}

const health = readJson(HEALTH, { failStreak: 0 });
health.lastRun = now();
let r = runWatch();
let kind = null, steps = [];
if (!r.ok) {
  kind = classify(r.out);
  if (kind === 'daemon') steps = fixDaemon();
  else if (kind === 'seen') steps = fixSeen();
  if (steps.length) { log(`${kind}: ${steps.join(' / ')}`); r = runWatch(); }
}
if (r.ok) {
  health.lastOk = health.lastRun; health.failStreak = 0; delete health.lastError;
  if (steps.length) health.lastRecovery = { at: health.lastRun, kind, steps };
  console.log(steps.length ? `(recovered: ${steps.join(' / ')})\n${r.out.trim()}` : r.out.trim());
} else {
  const k = classify(r.out);
  health.failStreak = (health.failStreak || 0) + 1;
  health.lastError = { at: health.lastRun, kind: k, message: r.out.trim().split('\n').slice(-3).join(' ') };
  const ask = k === 'login'
    ? 'Login expired. Please run node login.js (no automatic retries).'
    : `failed (${k}). ${steps.length ? 'Recovery did not help: ' + steps.join(' / ') : ''}`;
  console.log(`⚠ patrol failed (${health.failStreak} in a row)\n${ask}\n${health.lastError.message}`);
  log(`failed ${k} (${health.failStreak} in a row)`);
  process.exitCode = 1;
}

health.lastNotified = health.lastNotified || {};
if (!r.ok && health.failStreak === 3 && health.lastNotified.fail3 !== health.lastError.at) {
  notify([
    `Patrol failed 3 times in a row (last ${health.lastRun}, kind ${health.lastError.kind})`,
    `detail: ${health.lastError.message.slice(0, 120)}`,
    health.lastError.kind === 'login' ? 'Action: the Chat login has expired. Please run node login.js.' : 'Action: please check the cause (recovery is attempted once per patrol).',
  ], '3 failures in a row');
  health.lastNotified.fail3 = health.lastError.at;
}
if (r.ok) {
  const done = new Set(health.lastNotified.flaggedIds || []);
  for (const s of flaggedItems(r.out).filter(x => !done.has(x.id))) {
    notify([
      `A post seems to contain a secret (${s.head}, id ${s.id})`,
      `first line: ${s.first || '(no text)'}`,
      'Action: delete the post and revoke / rotate the token or password it contains.',
    ], `flagged ${s.id}`);
    done.add(s.id);
  }
  health.lastNotified.flaggedIds = [...done].slice(-200);
  try {
    const c = blindCheck(health, Date.now(), r.out);
    if (c.due) { notify(blindLines(c), 'possible blindness'); health.lastNotified.blindFor = c.last || 'none'; }
  } catch (e) { log(`blindness check failed: ${e.message}`); }
}
writeJson(HEALTH, health);

