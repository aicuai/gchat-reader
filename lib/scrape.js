// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Functions that read the Google Chat page. They run INSIDE the page (page.evaluate), so each one must be
// self-contained: no closures over this module, no require. They only read the DOM; nothing is clicked or typed.
// test/scrape.test.js runs them against small synthetic HTML fixtures (test/fixtures/), so a Google UI change shows
// up as a failing fixture test instead of a silent empty read.
// Selectors depend on the page structure (jsname and data-* attributes) and on the English UI.

// Conversation list from Home (recent) and the left navigation
function conversations(limit) {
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
}

// Messages of the topics matching sel, grouped by topic.
// Attachment labels also match the Japanese word for "attachment" (\u6dfb\u4ed8), for accounts with a Japanese UI.
function messages(sel) {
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
}

module.exports = { conversations, messages };
