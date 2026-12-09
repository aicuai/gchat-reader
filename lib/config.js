// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Configuration loader. Merges config.json (or config.example.json) with environment variables.
//   GCHAT_CONFIG       ... path to the config file (default: config.json in this folder)
//   GCHAT_HOME         ... folder for inbox, state, logs and drafts (default: config "dataDir", or ./data)
//   GCHAT_PROFILE      ... browser profile folder (default: config "profileDir", or %LOCALAPPDATA%/gchat-reader-<browser>)
//   GCHAT_BROWSER      ... "edge" (default) or "chrome"
//   GCHAT_BROWSER_PATH ... path to the browser executable (when it is not in a standard location)
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.join(__dirname, '..');

function load() {
  const file = process.env.GCHAT_CONFIG
    || [path.join(ROOT, 'config.json'), path.join(ROOT, 'config.example.json')].find(f => fs.existsSync(f));
  const cfg = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  cfg._file = file || '';
  cfg.spaces = cfg.spaces || [];
  cfg.selfNames = cfg.selfNames || [];
  cfg.botPrefix = cfg.botPrefix || '';
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
  cfg.browser = process.env.GCHAT_BROWSER || cfg.browser || 'edge';
  cfg.browserPath = process.env.GCHAT_BROWSER_PATH || cfg.browserPath || '';
  cfg.profileDir = process.env.GCHAT_PROFILE || cfg.profileDir || path.join(base, `gchat-reader-${cfg.browser}`);
  cfg.stateDir = path.join(base, 'gchat-reader'); // daemon key file and daemon log
  cfg.dataDir = path.resolve(ROOT, process.env.GCHAT_HOME || cfg.dataDir || 'data'); // watcher inbox and state
  return cfg;
}

// Is the sender me? True when the name equals one of config "selfNames" (whitespace and case are ignored).
function isSelfName(cfg, sender) {
  const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  const n = norm(sender);
  return !!n && cfg.selfNames.some(x => norm(x) === n);
}

module.exports = { load, isSelfName, ROOT };

