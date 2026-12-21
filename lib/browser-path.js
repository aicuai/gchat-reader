// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Finds the browser executable. Pure: the platform, environment and file check are injected (see test/).
// If the preferred browser is not installed, the other one is used and a note says so.
const path = require('path');

const NAMES = ['edge', 'chrome'];

function candidates(name, { platform, env }) {
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES || 'C:\\Program Files', env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', env.LOCALAPPDATA].filter(Boolean);
    const rel = name === 'edge' ? ['Microsoft', 'Edge', 'Application', 'msedge.exe'] : ['Google', 'Chrome', 'Application', 'chrome.exe'];
    return [...new Set(roots.map(r => path.win32.join(r, ...rel)))];
  }
  if (platform === 'darwin') {
    const app = name === 'edge' ? 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge' : 'Google Chrome.app/Contents/MacOS/Google Chrome';
    return [`/Applications/${app}`, ...(env.HOME ? [path.posix.join(env.HOME, 'Applications', app)] : [])];
  }
  return name === 'edge'
    ? ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge']
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
}

// Returns { name, exe, note }. exe is '' when nothing was found.
function findBrowser({ preferred = 'edge', browserPath = '', platform = process.platform, env = process.env, exists }) {
  const want = String(preferred).toLowerCase() === 'chrome' ? 'chrome' : 'edge';
  if (browserPath) return { name: want, exe: browserPath, note: '' };
  for (const name of [want, ...NAMES.filter(n => n !== want)]) {
    const exe = candidates(name, { platform, env }).find(p => exists(p));
    if (exe) return { name, exe, note: name === want ? '' : `${want} was not found; using ${name} instead (set GCHAT_BROWSER=${name} to silence this)` };
  }
  return { name: want, exe: '', note: '' };
}

module.exports = { findBrowser, candidates };
