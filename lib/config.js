// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Configuration loader. Merges config.json (or config.example.json) with environment variables.
//   GCHAT_CONFIG       ... path to the config file (default: config.json in this folder)
//   GCHAT_HOME         ... folder for inbox, state, logs and drafts (default: config "dataDir", or ./data)
//   GCHAT_PROFILE      ... browser profile folder (default: config "profileDir", or <app data>/gchat-reader-<browser>)
//   GCHAT_BROWSER      ... "edge" (default) or "chrome". If the chosen one is not installed, the other one is used.
//   GCHAT_BROWSER_PATH ... path to the browser executable (when it is not in a standard location)
// <app data> is %LOCALAPPDATA% on Windows, ~/Library/Application Support on macOS and $XDG_DATA_HOME
// (or ~/.local/share) elsewhere.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { findBrowser } = require('./browser-path');

const ROOT = path.join(__dirname, '..');

// Folder for per-user application data on each OS.
function appDataDir({ platform = process.platform, env = process.env, homedir = os.homedir() } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') return env.LOCALAPPDATA || p.join(homedir, 'AppData', 'Local');
  if (platform === 'darwin') return p.join(homedir, 'Library', 'Application Support');
  return env.XDG_DATA_HOME || p.join(homedir, '.local', 'share');
}

// Versions before 1.1.0 used ~/.local/share on macOS too. If that folder exists and the new one does not,
// keep using the old one, so an existing login is not lost.
function withLegacy(dir, name, { platform, homedir, exists }) {
  if (platform !== 'darwin') return dir;
  const legacy = path.posix.join(homedir, '.local', 'share', name);
  return !exists(dir) && exists(legacy) ? legacy : dir;
}

// Pure part of load(): everything that depends on the OS is injected, so it can be tested for every platform.
function resolve(fileCfg = {}, opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const homedir = opts.homedir || os.homedir();
  const exists = opts.exists || fs.existsSync;
  const p = platform === 'win32' ? path.win32 : path.posix;
  const cfg = { ...fileCfg };
  cfg.spaces = cfg.spaces || [];
  cfg.selfNames = cfg.selfNames || [];
  cfg.botPrefix = cfg.botPrefix || '';
  const base = appDataDir({ platform, env, homedir });
  const b = findBrowser({
    preferred: env.GCHAT_BROWSER || cfg.browser || 'edge',
    browserPath: env.GCHAT_BROWSER_PATH || cfg.browserPath || '',
    platform, env, exists,
  });
  cfg.browser = b.name;            // the browser actually used (may differ from the preferred one, see browserNote)
  cfg.browserPath = b.exe || '';   // empty when no browser was found; browser.js reports it on launch
  cfg.browserNote = b.note || '';
  const profile = `gchat-reader-${cfg.browser}`;
  cfg.profileDir = env.GCHAT_PROFILE || cfg.profileDir || withLegacy(p.join(base, profile), profile, { platform, homedir, exists });
  cfg.stateDir = withLegacy(p.join(base, 'gchat-reader'), 'gchat-reader', { platform, homedir, exists }); // daemon key file and log
  cfg.dataDir = p.resolve(opts.root || ROOT, env.GCHAT_HOME || cfg.dataDir || 'data'); // watcher inbox and state
  return cfg;
}

function load(opts = {}) {
  const env = opts.env || process.env;
  const file = env.GCHAT_CONFIG
    || [path.join(ROOT, 'config.json'), path.join(ROOT, 'config.example.json')].find(f => fs.existsSync(f));
  const fileCfg = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const cfg = resolve(fileCfg, opts);
  cfg._file = file || '';
  return cfg;
}

// Is the sender me? True when the name equals one of config "selfNames" (whitespace and case are ignored).
function isSelfName(cfg, sender) {
  const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  const n = norm(sender);
  return !!n && cfg.selfNames.some(x => norm(x) === n);
}

module.exports = { load, resolve, appDataDir, isSelfName, ROOT };
