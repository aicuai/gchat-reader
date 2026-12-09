// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Reads the conversation list and messages from the Google Chat web UI (chat.google.com/app/...).
// - Read only. Never types into the compose box, never clicks Send, never presses Enter.
// - Side effect: opening a space or thread marks it as read in Chat (same as opening it yourself).
// - Depends on the page structure (jsname and data-* attributes). If Google changes the UI, the selectors need fixing.
const { launch, sleep } = require('./browser');

const BASE = 'https://chat.google.com/app';
let idleCloseMs = 10 * 60 * 1000; // the daemon sets this to 0 and closes the browser itself

let browser = null, page = null, idleTimer = null;

function setIdleClose(ms) { idleCloseMs = ms; }

async function getPage() {
  clearTimeout(idleTimer);
  if (idleCloseMs) idleTimer = setTimeout(close, idleCloseMs);
  if (browser && browser.connected && page && !page.isClosed()) return page;
  browser = await launch();
  page = await browser.newPage();
  // If the compose box holds a draft, reloading shows a "Leave page?" dialog and blocks. Chat keeps the draft, so accept it.
  page.on('dialog', d => d.accept().catch(() => {}));
  return page;
}

async function close() {
  clearTimeout(idleTimer);
  const b = browser;
  browser = null; page = null;
  if (b) await b.close().catch(() => {});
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
  let m = s.match(/\/(?:room|space|chat)\/([\w-]+)(?:\/(?:topic\/)?([\w-]+))?/);
  if (m && /chat\.google\.com|mail\.google\.com/.test(s)) return { id: m[1], topic: m[2] };
  m = s.match(/^(?:space|dm)\/([\w-]+)$/);
  if (m) return { id: m[1] };
  if (/^[\w-]+$/.test(s)) return { id: s };
  throw new Error('Cannot understand the space: ' + s);
}

// Conversation list from Home (recent) and the left navigation
async function listConversations({ limit = 40 } = {}) {
  const p = await goto(`${BASE}/home`, 'span[role=listitem][data-group-type]');
  return p.evaluate(limit => {
    const clean = s => (s || '').replace(/\s+/g, ' ').trim();
    const STRIP = /\b(Summarize|Mark as unread|Mark as read|Options|Open in a pop-up|Press tab for more options\.|Conversation|Space| App)\b/g;
    const items = [];
    const seen = new Set();
    // Home list (has data-group-type). One row per topic.
    for (const e of document.querySelectorAll('span[role=listitem][data-group-type]')) {
      const gid = e.getAttribute('data-group-id'), topic = e.getAttribute('data-topic-id') || '';
      const key = gid + '/' + topic;
      if (seen.has(key)) continue;
      seen.add(key);
      const lines = (e.innerText || '').replace(/\n?@\n([^\n]+)\n?/g, ' @$1 ').split('\n').map(clean).filter(Boolean)
        .filter(l => !/^(Summarize|Mark as unread|Mark as read|Options|Press tab for more options\.|Thread|Latest reply|Message|App)$/.test(l));
      items.push({
        group: gid, topic,
        type: { 2: 'app', 4: 'space', 6: 'dm' }[e.getAttribute('data-group-type')] || e.getAttribute('data-group-type'),
        unread: e.getAttribute('data-is-unread') === 'true',
        time: +e.getAttribute('data-display-timestamp') || 0,
        name: lines[0] || '',
        preview: lines.slice(1).join(' / ').slice(0, 200),
      });
    }
    // Conversations that appear only in the left navigation (not on Home)
    for (const e of document.querySelectorAll('span[role=listitem][data-group-id]:not([data-group-type])')) {
      const gid = e.getAttribute('data-group-id');
      if (items.some(i => i.group === gid)) continue;
      if (seen.has(gid + '/')) continue;
      seen.add(gid + '/');
      items.push({
        group: gid, topic: '', type: gid.startsWith('dm/') ? 'dm' : 'space',
        unread: /\bunread\b/i.test(e.getAttribute('aria-label') || '') || !!e.querySelector('[aria-label*="unread" i]'),
        time: +e.getAttribute('data-display-timestamp') || 0,
        name: clean((e.innerText || '').replace(STRIP, '')),
        preview: '',
      });
    }
    return items.sort((a, b) => b.time - a.time).slice(0, limit);
  }, limit);
}

// Collect messages of the topics matching topicSel, grouped by topic
function scrapeMessages(p, topicSel) {
  return p.evaluate(sel => {
    // A mention chip comes out of innerText as "\n@\nName\n"; join it back into one word
    const clean = s => (s || '').replace(/\u200b/g, '').replace(/\n?@\n([^\n]+)\n?/g, ' @$1 ').replace(/^ +| +$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
    const topics = [];
    for (const t of document.querySelectorAll(sel)) {
      const msgs = [];
      for (const m of t.querySelectorAll('div[jsname=Ne3sFf][data-id]')) {
        const who = m.querySelector('[data-name]');
        const ts = m.querySelector('[data-absolute-timestamp]');
        const body = m.querySelector('[jsname=bgckF]');
        const links = body ? [...body.querySelectorAll('a[href]')].map(a => a.href).filter(h => /^https?:/.test(h) && !body.innerText.includes(h)) : [];
        const attach = [...m.querySelectorAll('[aria-label]')].map(a => a.getAttribute('aria-label')).filter(l => /attachment|\u6dfb\u4ed8|\.(pdf|xlsx?|docx?|pptx?|png|jpe?g|zip|csv)\b/i.test(l));
        msgs.push({
          id: m.getAttribute('data-id'),
          sender: who ? who.getAttribute('data-name') : '',
          email: who ? (who.getAttribute('data-hovercard-id') || '') : '',
          self: !!(who && /^You$/.test((who.innerText || '').trim())),
          time: ts ? +ts.getAttribute('data-absolute-timestamp') : 0,
          text: body ? clean(body.innerText) : '',
          links: [...new Set(links)],
          attachments: [...new Set(attach)],
        });
      }
      const tail = (t.innerText || '').replace(/\s+/g, ' ');
      const rc = tail.match(/(\d+) repl(?:y|ies)/);
      const last = tail.match(/Last Reply:? ([^,]+?)(?: Add reaction| ,|$)/);
      const sysline = !msgs.some(m => m.text) ? (tail.match(/Space update: .*/) || [''])[0].slice(0, 200) : '';
      topics.push({
        topic: t.getAttribute('data-topic-id'),
        unreadReplies: +t.getAttribute('data-unread-reply-count') || 0,
        replies: rc ? +rc[1] : 0,
        lastReply: last ? last[1].trim() : '',
        system: sysline,
        messages: msgs,
      });
    }
    return topics;
  }, topicSel);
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
  const root = `[data-topic-id="${topic}"][data-is-detailed-thread-view=true]`;
  const p = await goto(`${BASE}/chat/${t.id}/topic/${topic}`, `${root} div[jsname=Ne3sFf][data-id]`);
  await scrollUp(p, root, 5);
  const list = await scrapeMessages(p, root);
  const messages = list.flatMap(x => x.messages);
  return { space: t.id, topic, name: await pageTitle(p), url: `https://chat.google.com/app/chat/${t.id}/topic/${topic}`, messages };
}

module.exports = { listConversations, readSpace, readThread, close, parseTarget, setIdleClose };

