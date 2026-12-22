// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Reads the conversation list and messages from the Google Chat web UI (chat.google.com/app/...).
// - Read only. Never types into the compose box, never clicks Send, never presses Enter.
// - Side effect: opening a space or thread marks it as read in Chat (same as opening it yourself).
// - Depends on the page structure (jsname and data-* attributes). If Google changes the UI, the selectors need fixing.
const { launch, sleep } = require('./browser');
const scrape = require('./scrape');
const recycle = require('./recycle');
const { createTabKeeper } = require('./tab');

const BASE = 'https://chat.google.com/app';
let idleCloseMs = 10 * 60 * 1000; // the daemon sets this to 0 and closes the browser itself
let idleTimer = null;

// One reading tab, replaced when it grows too much (lib/recycle.js, lib/tab.js). Limits: GCHAT_RECYCLE_* or config "recycle".
const tabs = createTabKeeper({
  launch: () => launch(),
  limits: recycle.limits(process.env, require('./config').load()),
  log: s => console.error(new Date().toISOString(), s), // stderr: the daemon log (stdout is the MCP channel elsewhere)
});

function setIdleClose(ms) { idleCloseMs = ms; }

async function getPage() {
  clearTimeout(idleTimer);
  if (idleCloseMs) idleTimer = setTimeout(close, idleCloseMs);
  return tabs.get();
}

const stats = () => tabs.stats();

async function close() {
  clearTimeout(idleTimer);
  await tabs.close();
}

// If Chat is already open, navigate inside the page without reloading (about 1-2 s; a reload takes about 10 s).
// waitSelector must be an element specific to the destination, so we do not stop on an element of the previous view.
async function goto(url, waitSelector) {
  const p = await getPage();
  const loginError = () => { if (/accounts\.google\.com/.test(p.url())) throw new Error('Login expired. Run node login.js'); };
  if (p.url().startsWith(BASE + '/')) {
    await p.evaluate(u => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);
    const ok = await p.waitForSelector(waitSelector, { timeout: 15000 }).then(() => true, () => false);
    if (ok) { await sleep(800); loginError(); return p; }
  }
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  loginError();
  await p.waitForSelector(waitSelector, { timeout: 30000 }).catch(() => {});
  await sleep(1500); // let rendering finish
  loginError();
  return p;
}

// Accepts "space/<ID>", "dm/<ID>", a bare ID, or a chat.google.com URL. Returns { id, topic }.
function parseTarget(s) {
  s = String(s).trim();
  if (/^https:\/\/(chat|mail)\.google\.com\//.test(s)) {
    // Try room/space/dm first: Gmail URLs look like mail.google.com/chat/u/0/#chat/space/<ID>, where "/chat/u" is not a space
    const m = s.match(/\/(?:room|space|dm)\/([\w-]+)(?:\/(?:topic\/)?([\w-]+))?/) || s.match(/\/chat\/([\w-]+)(?:\/(?:topic\/)?([\w-]+))?/);
    if (m) return { id: m[1], topic: m[2] };
  }
  let m;
  m = s.match(/^(?:space|dm)\/([\w-]+)$/);
  if (m) return { id: m[1] };
  if (/^[\w-]+$/.test(s)) return { id: s };
  throw new Error('Cannot understand the space: ' + s);
}

// Conversation list from Home (recent) and the left navigation
async function listConversations({ limit = 40 } = {}) {
  const p = await goto(`${BASE}/home`, 'span[role=listitem][data-group-type]');
  return p.evaluate(scrape.conversations, limit);
}

// Collect messages of the topics matching topicSel, grouped by topic
function scrapeMessages(p, topicSel) {
  return p.evaluate(scrape.messages, topicSel);
}

// Scroll the message list's scrollable parent to the top so older messages load
async function scrollUp(p, rootSel, rounds) {
  for (let i = 0; i < rounds; i++) {
    const moved = await p.evaluate(root => {
      const first = document.querySelector(root + ' div[jsname=Ne3sFf][data-id]');
      for (let e = first && first.parentElement; e; e = e.parentElement) {
        const st = getComputedStyle(e);
        if (/(auto|scroll)/.test(st.overflowY) && e.scrollHeight > e.clientHeight) {
          if (e.scrollTop === 0) return false;
          e.scrollTop = 0; return true;
        }
      }
      return false;
    }, rootSel);
    if (!moved) break;
    await sleep(1200);
  }
}

async function pageTitle(p) {
  return (await p.title()).replace(/ - (Google )?Chat$/, '');
}

// Recent messages of a space / DM (the first message of each topic; read replies with readThread)
async function readSpace(target, { topics = 20 } = {}) {
  const { id } = parseTarget(target);
  const root = `div[role=main][data-group-id$="/${id}"]`;
  const sel = `${root} [data-topic-id][data-is-detailed-thread-view=false]`;
  const p = await goto(`${BASE}/chat/${id}`, `${root} div[jsname=Ne3sFf][data-id]`);
  let list = await scrapeMessages(p, sel);
  let rounds = 0;
  while (list.length < topics && rounds < 10) {
    const n = list.length;
    await scrollUp(p, root, 1);
    list = await scrapeMessages(p, sel);
    rounds++;
    if (list.length === n) break;
  }
  return { space: id, name: await pageTitle(p), url: `https://chat.google.com/app/chat/${id}`, topics: list.slice(-topics) };
}

// All messages of a thread (topic)
async function readThread(target, topicId) {
  const t = parseTarget(target);
  const topic = topicId || t.topic;
  if (!topic) throw new Error('A topic ID is required');
  if (!/^[\w-]+$/.test(topic)) throw new Error('A topic ID must be letters, digits, _ or -'); // it goes into a URL and a CSS selector
  const root = `[data-topic-id="${topic}"][data-is-detailed-thread-view=true]`;
  const p = await goto(`${BASE}/chat/${t.id}/topic/${topic}`, `${root} div[jsname=Ne3sFf][data-id]`);
  await scrollUp(p, root, 5);
  const list = await scrapeMessages(p, root);
  const messages = list.flatMap(x => x.messages);
  return { space: t.id, topic, name: await pageTitle(p), url: `https://chat.google.com/app/chat/${t.id}/topic/${topic}`, messages };
}

module.exports = { listConversations, readSpace, readThread, close, parseTarget, setIdleClose, stats };

