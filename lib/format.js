// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Formats read results as Markdown that is easy for both Claude and humans to read.
const fmtTime = ms => {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const indent = (s, pre) => s.split('\n').map(l => pre + l).join('\n');

function fmtMessage(m, { maxChars } = {}) {
  let text = m.text || '(no text)';
  if (maxChars && text.length > maxChars) text = text.slice(0, maxChars) + ` ... (${text.length - maxChars} more chars)`;
  const extra = [
    ...m.links.map(l => `🔗 ${l}`),
    ...m.attachments.map(a => `📎 ${a}`),
  ];
  return `**${m.sender}**${m.self ? ' (me)' : ''} · ${fmtTime(m.time)} · id=${m.id}\n${indent(text, '> ')}${extra.length ? '\n' + extra.join('\n') : ''}`;
}

function fmtConversations(items) {
  const lines = items.map(i => {
    const ref = i.topic ? `${i.group} topic=${i.topic}` : i.group;
    return `- ${i.unread ? '🔴 unread ' : ''}[${i.type}] **${i.name}** · ${fmtTime(i.time)} · \`${ref}\`${i.preview ? `\n  ${i.preview}` : ''}`;
  });
  return `# Recent conversations (${items.length}, newest first)\n\n${lines.join('\n')}`;
}

function fmtSpace(r, opts = {}) {
  const parts = r.topics.map(t => {
    if (!t.messages.some(m => m.text) && t.system) return `---\n_${t.system}_`;
    const head = t.messages.map(m => fmtMessage(m, opts)).join('\n\n');
    const rep = t.replies ? `\n\n↳ ${t.replies} replies${t.unreadReplies ? ` (${t.unreadReplies} unread)` : ''}${t.lastReply ? ` · last ${t.lastReply}` : ''} · topic=${t.topic}` : '';
    return `---\n${head}${rep}`;
  });
  return `# ${r.name}\n${r.url}\n\n${parts.join('\n\n')}`;
}

function fmtThread(r, opts = {}) {
  return `# ${r.name} (thread)\n${r.url}\n\n${r.messages.map(m => '---\n' + fmtMessage(m, opts)).join('\n\n')}`;
}

module.exports = { fmtConversations, fmtSpace, fmtThread, fmtTime };

