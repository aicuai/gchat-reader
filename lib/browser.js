// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Launches the browser (Edge by default, Chrome if Edge is not installed) with a dedicated profile.
// - The login session lives in the profile folder (config "profileDir"). Deleting it is the same as logging out.
// - Some corporate conditional-access policies allow Google sign-in from one browser only. Choose it with GCHAT_BROWSER.
// - This tool only READS Google Chat. There is no code that clicks Send or presses Enter anywhere.
const fs = require('fs');
const path = require('path');
const cfg = require('./config').load();

// Executable discovery (with fallback to the other browser) lives in config.js / browser-path.js.
const NAME = cfg.browser;
const EXE = cfg.browserPath;
const PROFILE = cfg.profileDir;
const CHAT_URL = 'https://chat.google.com/u/0/';

// We do not use puppeteer.launch. Some Edge versions relaunch themselves with the same arguments, and the first
// process exits with code 0. puppeteer.launch treats that as "Failed to launch ... Code: 0", while the real Edge keeps
// running and holds the profile. So we spawn the browser ourselves, wait for the port written to DevToolsActivePort in
// the profile, and connect to it. If a previous browser is still running, we reuse it.
// Security note (see docs/DS-930-review.md): the DevTools port listens on 127.0.0.1 only, on a random port
// (--remote-debugging-port=0), while the browser runs. DevTools has no authentication, so another program running
// on this machine could connect to it while it is open. The daemon closes the browser when it exits (2 hours idle by
// default; GCHAT_IDLE_MIN shortens it). A pipe transport would avoid the port but breaks the Edge relaunch case above.
const PORT_FILE = path.join(PROFILE, 'DevToolsActivePort');
let noted = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function tryConnect(puppeteer, viewport) {
  let txt;
  try { txt = fs.readFileSync(PORT_FILE, 'utf8'); } catch { return null; }
  const [port, wsPath] = txt.split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port || '') || !/^\/devtools\/browser\/[\w-]+$/.test(wsPath || '')) return null;
  try {
    return await puppeteer.connect({ browserWSEndpoint: `ws://127.0.0.1:${port}${wsPath}`, defaultViewport: viewport, protocolTimeout: 120000 });
  } catch { return null; }
}

async function launch({ headless = true } = {}) {
  if (!EXE) throw new Error('Neither Edge nor Chrome was found. Install one of them, or set GCHAT_BROWSER_PATH to the browser executable');
  if (cfg.browserNote && !noted) { noted = true; console.error(cfg.browserNote); } // stderr: stdout is the MCP channel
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

