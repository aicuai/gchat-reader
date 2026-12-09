// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Launches the browser (Edge by default) with a dedicated profile.
// - The login session lives in the profile folder (config "profileDir"). Deleting it is the same as logging out.
// - Some corporate conditional-access policies allow Google sign-in from one browser only. Choose it with GCHAT_BROWSER.
// - This tool only READS Google Chat. There is no code that clicks Send or presses Enter anywhere.
const fs = require('fs');
const path = require('path');
const cfg = require('./config').load();

const BROWSERS = {
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/microsoft-edge',
  ],
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
  ],
};
const NAME = cfg.browser === 'chrome' ? 'chrome' : 'edge';
const EXE = cfg.browserPath || BROWSERS[NAME].find(p => fs.existsSync(p));
const PROFILE = cfg.profileDir;
const CHAT_URL = 'https://chat.google.com/u/0/';

// We do not use puppeteer.launch. Some Edge versions relaunch themselves with the same arguments, and the first
// process exits with code 0. puppeteer.launch treats that as "Failed to launch ... Code: 0", while the real Edge keeps
// running and holds the profile. So we spawn the browser ourselves, wait for the port written to DevToolsActivePort in
// the profile, and connect to it. If a previous browser is still running, we reuse it.
const PORT_FILE = path.join(PROFILE, 'DevToolsActivePort');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tryConnect(puppeteer, viewport) {
  let txt;
  try { txt = fs.readFileSync(PORT_FILE, 'utf8'); } catch { return null; }
  const [port, wsPath] = txt.split(/\r?\n/);
  if (!port || !wsPath) return null;
  try {
    return await puppeteer.connect({ browserWSEndpoint: `ws://127.0.0.1:${port}${wsPath}`, defaultViewport: viewport, protocolTimeout: 120000 });
  } catch { return null; }
}

async function launch({ headless = true } = {}) {
  if (!EXE) throw new Error(`${NAME} was not found (set GCHAT_BROWSER_PATH)`);
  // Loaded lazily to keep MCP server startup fast
  const puppeteer = require('puppeteer-core');
  const viewport = headless ? { width: 1400, height: 1000 } : null;

  const old = await tryConnect(puppeteer, viewport);
  if (old) {
    if (headless) return old;
    await old.close().catch(() => {}); // for login (headed), close the leftover headless browser and start again
    await sleep(2000);
  }
  try { fs.unlinkSync(PORT_FILE); } catch {}
  fs.mkdirSync(PROFILE, { recursive: true });

  const args = [`--user-data-dir=${PROFILE}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check'];
  if (headless) args.push('--headless=new', '--window-size=1400,1000');
  args.push('about:blank');
  const { spawn } = require('child_process');
  spawn(EXE, args, { detached: true, stdio: 'ignore', windowsHide: headless }).unref();

  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const b = await tryConnect(puppeteer, viewport);
    if (b) return b;
  }
  throw new Error(`${NAME} was started but could not connect within 30 seconds (${PORT_FILE})`);
}

module.exports = { launch, sleep, PROFILE, CHAT_URL, NAME };

