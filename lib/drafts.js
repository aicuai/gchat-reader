// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Drafts are saved as Markdown in <dataDir>/drafts (local files only; nothing is written to Chat).
// To send, copyDraft puts the text on the clipboard and opens the space/thread in your normal browser.
// A human pastes and sends.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawn } = require('child_process');
const { parseTarget } = require('./chat');
const cfg = require('./config').load();

const DIR = path.join(cfg.dataDir, 'drafts');

function chatUrl(space, topic) {
  return `https://chat.google.com/app/chat/${space}${topic ? `/topic/${topic}` : ''}`;
}

function stamp() {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// The body is below the "---" line. Above it is the header (where the reply goes).
function saveDraft({ target, topic, text, title = '', context = '' }) {
  const t = parseTarget(target);
  const top = topic || t.topic || '';
  if (top && !/^[\w-]+$/.test(top)) throw new Error('topic must be letters, digits, _ or -'); // ファイル名に入るので（2026-12-22）
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `${stamp()}-${t.id}${top ? '-' + top : ''}.md`);
  const head = [
    `# Draft${title ? ': ' + title : ''}`,
    `- to: ${chatUrl(t.id, top)}`,
    `- space=${t.id}${top ? ` topic=${top}` : ''}`,
    ...(context ? [`- in reply to: ${context.replace(/\s+/g, ' ').slice(0, 200)}`] : []),
    '',
    '(The body is below this line. Nothing is sent.)',
    '---',
  ].join('\n');
  fs.writeFileSync(file, `${head}\n${text.replace(/\s+$/, '')}\n`, 'utf8');
  return { file, url: chatUrl(t.id, top) };
}

function readDraft(file) {
  // drafts/ の外は読まない（MCP から任意のファイルを読んでクリップボードや入力欄に入れられないように。2026-12-22）
  const abs = path.join(DIR, path.basename(String(file)));
  if (!abs.endsWith('.md')) throw new Error('Drafts can only be read from the drafts folder (.md)');
  const raw = fs.readFileSync(abs, 'utf8');
  const i = raw.indexOf('\n---\n');
  const body = i >= 0 ? raw.slice(i + 5) : raw;
  const m = raw.match(/space=([\w-]+)(?: topic=([\w-]+))?/);
  return { file: abs, text: body.replace(/\s+$/, ''), url: m ? chatUrl(m[1], m[2]) : '' };
}

function listDrafts() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter(f => f.endsWith('.md')).sort().reverse().map(f => {
    const d = readDraft(f);
    return { file: f, url: d.url, preview: d.text.replace(/\s+/g, ' ').slice(0, 80) };
  });
}

// Put text on the clipboard. On Windows, pass it to PowerShell through a temp file so UTF-8 survives.
function setClipboard(text) {
  if (process.platform === 'darwin') { execFileSync('pbcopy', [], { input: text }); return; }
  if (process.platform !== 'win32') { execFileSync('xclip', ['-selection', 'clipboard'], { input: text }); return; }
  const tmp = path.join(os.tmpdir(), `gchat-clip-${process.pid}.txt`);
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-Content -Raw -Encoding UTF8 -LiteralPath '${tmp.replace(/'/g, "''")}' | Set-Clipboard`], { stdio: 'ignore', timeout: 20000 });
  } finally { fs.rmSync(tmp, { force: true }); }
}

// Open in your normal browser (not this tool's browser). Opens only; never types or sends.
function openInBrowser(url) {
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [url], { detached: true, stdio: 'ignore' }).unref();
}

function copyDraft(file, { open = true } = {}) {
  const d = readDraft(file);
  setClipboard(d.text);
  if (open && d.url) openInBrowser(d.url);
  return d;
}

module.exports = { saveDraft, readDraft, listDrafts, copyDraft, openInBrowser, DIR };

