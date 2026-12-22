// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Watches Google Chat spaces and appends new messages (including new thread replies) to <dataDir>/inbox/YYYY-MM-DD.md.
//   node watch.js            ... check once (print new messages and append them to the inbox)
//   node watch.js --baseline ... record everything currently visible as "seen" without writing the inbox (first run)
//   node watch.js --dry-run  ... read only; write nothing and print how many messages would be new
// - The spaces to watch come from config.json ("spaces"). Reads go through the daemon (started if needed).
// - Nothing is written to Chat. Notifications are produced by monitor-events.js, which watches the inbox.
// Note: opening a space or thread marks it as read in Chat.
const fs = require('fs');
const path = require('path');
const daemon = require('./lib/daemon-client');
const { mask, looksSensitive } = require('./lib/mask');
const { load, isSelfName } = require('./lib/config');
const { capReplies } = require('./lib/seen');

const CONFIG = load();
const DATA = CONFIG.dataDir;
const STATE_FILE = path.join(DATA, 'state', 'seen.json');
const INBOX = path.join(DATA, 'inbox');
const LOG = path.join(DATA, 'state', 'watch.log');
const baseline = process.argv.includes('--baseline');
const DRY = process.argv.includes('--dry-run');

const pad = n => String(n).padStart(2, '0');
const fmt = ms => { const d = new Date(ms || Date.now()); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const today = () => fmt().slice(0, 10);

// Start empty only when the state file does not exist. Stop if it is corrupted (do not re-report everything as new).
function loadState() {
  if (!fs.existsSync(STATE_FILE)) return { spaces: {} };
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch (e) { throw new Error(`seen.json is corrupted (${e.message}). Fix it, or delete it and run --baseline again`); }
}
// Write to a temp file and rename (a crash mid-write cannot corrupt seen.json). Keep the previous version as .bak.
function saveState(s) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const tmp = STATE_FILE + '.tmp';
  if (fs.existsSync(STATE_FILE)) { try { JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); fs.copyFileSync(STATE_FILE, STATE_FILE + '.bak'); } catch { /* never back up a corrupted file */ } }
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
}
function log(line) { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, `${fmt()} ${line}\n`, 'utf8'); }

// One inbox entry. monitor-events.js and patrol.js parse this heading:
//   ### <time> · <sender>[ (me)] · <space name>[ · thread topic=<id>]
function render(spaceName, m, where) {
  const extra = [...(m.links || []).map(l => `🔗 ${l}`), ...(m.attachments || []).map(a => `📎 ${a}`)];
  const body = mask(m.text || '(no text)').split('\n').map(l => '> ' + l).join('\n');
  const warn = looksSensitive(m.text) ? '\n⚠ Looks like it contains a secret (masked). Consider deleting the post and revoking the secret.' : '';
  return `### ${fmt(m.time)} · ${m.sender}${m.self ? ' (me)' : ''} · ${spaceName}${where ? ' · ' + where : ''}\nid=${m.id}\n${body}${extra.length ? '\n' + extra.map(mask).join('\n') : ''}${warn}\n`;
}

// Is it my post? Besides "You" in the UI, also match config "selfNames" (posts from another device do not show "You").
const isSelf = m => !!m.self || isSelfName(CONFIG, m.sender);

module.exports = { render };
if (require.main !== module) return;

(async () => {
  if (!CONFIG.spaces.length) throw new Error(`No spaces to watch ("spaces" in ${CONFIG._file || 'config.json'})`);
  const state = loadState();
  const found = [];
  const readTotal = {};
  for (const sp of CONFIG.spaces) {
    const st = state.spaces[sp.space] || (state.spaces[sp.space] = { ids: [], replies: {} });
    const seen = new Set(st.ids);
    const r = await daemon.request('space', { space: sp.space, topics: sp.topics || 30 });
    readTotal[sp.name] = `${r.topics.length} topics, ${r.topics.reduce((a, t) => a + t.messages.length, 0)} messages`;
    for (const t of r.topics) {
      for (const m of t.messages) {
        if (!m.id || seen.has(m.id)) continue;
        seen.add(m.id);
        m.self = isSelf(m);
        if (m.text || (m.attachments || []).length) found.push({ sp, m, where: '' });
      }
      // Open a thread only when its reply count has changed, and pick up the new replies
      if (t.topic && t.replies && t.replies !== st.replies[t.topic]) {
        if (!baseline) {
          const th = await daemon.request('thread', { space: sp.space, topic: t.topic });
          for (const m of th.messages) {
            if (!m.id || seen.has(m.id)) continue;
            seen.add(m.id);
            m.self = isSelf(m);
            found.push({ sp, m, where: `thread topic=${t.topic}` });
          }
        }
        st.replies[t.topic] = t.replies;
      }
    }
    // Reply counts are kept per topic. Without a cap they grow forever (one entry per topic ever seen). Keep the
    // topics visible now plus the most recently seen others; a dropped topic costs at most one extra thread read.
    st.replies = capReplies(st.replies, r.topics.map(t => t.topic), Math.max(200, 5 * (sp.topics || 30)));
    st.ids = [...seen].slice(-2000);
    st.checkedAt = fmt();
  }
  if (DRY) {
    const by = CONFIG.spaces.map(sp => `${sp.name} ${found.filter(f => f.sp.space === sp.space).length}`).join(', ');
    console.log(`[dry run] ${found.length} would be new (${by}), ${found.filter(f => f.m.self).length} of them mine. Read: ${Object.entries(readTotal).map(([k, v]) => `${k} (${v})`).join(', ')}. Nothing was written.`);
    return;
  }
  if (baseline) {
    saveState(state);
    log(`baseline: recorded ${found.length} as seen`);
    console.log(`Baseline: recorded ${found.length} messages as seen (nothing written to the inbox).`);
    return;
  }
  found.sort((a, b) => (a.m.time || 0) - (b.m.time || 0));
  if (found.length) {
    fs.mkdirSync(INBOX, { recursive: true });
    const text = found.map(f => render(f.sp.name, f.m, f.where)).join('\n');
    fs.appendFileSync(path.join(INBOX, `${today()}.md`), `\n<!-- fetched ${fmt()} -->\n${text}`, 'utf8');
    console.log(`${found.length} new\n\n${text}`);
  } else {
    console.log('nothing new');
  }
  saveState(state);
  log(`check: ${found.length} new`);
})().catch(e => { log(`error: ${e.message}`); console.error(`failed: ${e.message}`); process.exitCode = 1; });

