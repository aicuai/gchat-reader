#!/usr/bin/env node
// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// MCP server (stdio) that reads Google Chat.
// - Reads are delegated to the daemon (daemon.js), which opens chat.google.com in a dedicated headless browser and
//   reads the page. The daemon is started automatically and exits 2 hours after the last request.
// - The only thing it writes is local drafts in <dataDir>/drafts. It has no way to write to Chat or send messages.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const daemon = require('./lib/daemon-client');
const fmt = require('./lib/format');
const drafts = require('./lib/drafts');
const { mask } = require('./lib/mask');

const server = new McpServer({ name: 'gchat', version: require('./package.json').version });

const text = s => ({ content: [{ type: 'text', text: mask(s) }] }); // mask secrets in tool output
const wrap = fn => async args => {
  try { return text(await fn(args)); }
  catch (e) { return { ...text('Error: ' + e.message), isError: true }; }
};

server.registerTool('gchat_list_conversations', {
  title: 'List recent conversations',
  description: 'Returns recent Google Chat conversations (spaces, DMs, threads), newest first. 🔴 marks unread. Pass the space/ID and topic= of a row to the other tools.',
  inputSchema: { limit: z.number().int().min(1).max(100).optional().describe('number of rows (default 40)'), unread_only: z.boolean().optional().describe('unread only') },
}, wrap(async ({ limit, unread_only }) => {
  let items = await daemon.request('list', { limit: limit || 40 });
  if (unread_only) items = items.filter(i => i.unread);
  return fmt.fmtConversations(items);
}));

server.registerTool('gchat_read_space', {
  title: 'Read a space / DM',
  description: 'Returns the recent topics (first message of each thread) of a space or DM, oldest first. Topics with replies show "↳ N replies · topic=..."; read them with gchat_read_thread. Note: opening a conversation marks it as read in Chat.',
  inputSchema: {
    space: z.string().describe('space/<ID>, dm/<ID>, a bare ID, or a chat.google.com URL'),
    topics: z.number().int().min(1).max(100).optional().describe('number of topics (default 20)'),
    max_chars: z.number().int().min(100).optional().describe('max characters per message (truncate long ones)'),
  },
}, wrap(async ({ space, topics, max_chars }) =>
  fmt.fmtSpace(await daemon.request('space', { space, topics: topics || 20 }), { maxChars: max_chars })));

server.registerTool('gchat_read_thread', {
  title: 'Read a thread',
  description: 'Returns the first message and all replies of a thread (topic). Note: opening a thread marks it as read in Chat.',
  inputSchema: {
    space: z.string().describe('space/<ID>, a bare ID, or a thread URL (topic may be omitted for a URL)'),
    topic: z.string().optional().describe('topic ID'),
    max_chars: z.number().int().min(100).optional(),
  },
}, wrap(async ({ space, topic, max_chars }) =>
  fmt.fmtThread(await daemon.request('thread', { space, topic }), { maxChars: max_chars })));

server.registerTool('gchat_save_draft', {
  title: 'Save a draft',
  description: 'Saves a reply/post draft as Markdown in the local drafts folder. Nothing is sent to Chat. After saving, show the user the file path and the text and wait for edits.',
  inputSchema: {
    space: z.string().describe('target space (space/... or URL)'),
    topic: z.string().optional().describe('topic ID when replying in a thread'),
    text: z.string().describe('body, ready to paste into Chat (avoid Markdown headings and tables; Chat does not render them)'),
    title: z.string().optional().describe('short title of the draft'),
    in_reply_to: z.string().optional().describe('summary of the message being replied to (for reference)'),
  },
}, wrap(async ({ space, topic, text: body, title, in_reply_to }) => {
  const r = drafts.saveDraft({ target: space, topic, text: body, title, context: in_reply_to });
  return `Draft saved (nothing was sent)\nfile: ${r.file}\nto: ${r.url}`;
}));

server.registerTool('gchat_list_drafts', {
  title: 'List drafts',
  description: 'Lists drafts in the local drafts folder, newest first.',
  inputSchema: {},
}, wrap(async () => {
  const list = drafts.listDrafts();
  return list.length ? list.map(d => `- ${d.file}\n  ${d.url}\n  ${d.preview}`).join('\n') : 'No drafts.';
}));

server.registerTool('gchat_copy_draft', {
  title: 'Copy a draft to the clipboard',
  description: 'Puts the draft text on the clipboard and opens the target space (thread) in the user\'s normal browser. The user pastes and sends. Use only when the user explicitly says to send or copy this draft.',
  inputSchema: {
    file: z.string().describe('draft file name or path'),
    open: z.boolean().optional().describe('open the target in the browser (default true)'),
  },
}, wrap(async ({ file, open }) => {
  const d = drafts.copyDraft(file, { open: open !== false });
  return `Copied to the clipboard (${d.text.length} chars). ${open !== false ? `Opened ${d.url} in the browser; ` : ''}paste it into the compose box, check it, and send it yourself.`;
}));

server.connect(new StdioServerTransport());

