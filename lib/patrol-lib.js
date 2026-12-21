// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Pure helpers of patrol.js (failure classifier, process matching), kept apart so they can be tested.

// What kind of failure is this watch.js output?
function classify(out) {
  if (/Login expired/.test(out)) return 'login';
  if (/seen\.json is corrupted/.test(out)) return 'seen';
  if (/daemon|could not connect|ECONN|timed out|ETIMEDOUT|Target closed|Session closed|Protocol error/i.test(out)) return 'daemon';
  return 'unknown';
}

// From watch.js output, pick new messages flagged with ⚠: heading, id, first line (already masked)
function flaggedItems(out) {
  return out.split(/\n(?=### )/).filter(b => /^### /.test(b) && /⚠ Looks like it contains a secret/.test(b)).map(b => {
    const head = (b.match(/^### (.+)$/m) || [])[1] || '';
    const id = (b.match(/^id=(\S+)/m) || [])[1] || '';
    const first = ((b.match(/^> (.*\S.*)$/m) || [])[1] || '').slice(0, 80);
    return { head, id, first };
  }).filter(x => x.id);
}

// Is this command line the main process (no --type=) of a headless browser that uses exactly our profile?
// Headed browsers (e.g. during login.js) and other profiles (your normal browser) never match.
function isOurHeadless(cmdline, profile) {
  const c = String(cmdline || '');
  if (!/--headless\b/.test(c) || /--type=/.test(c)) return false;
  const p = String(profile).replace(/[\\/]+$/, '');
  const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The value may be quoted, and must end right after the profile path (so "-edge" does not match "-edge2").
  return new RegExp(`--user-data-dir="?${esc}"?(?=\\s|$)`).test(c);
}

// Parses "ps -axww -o pid=,args=" output (macOS and Linux) and returns the PIDs of our headless browsers.
function headlessPidsFromPs(psOut, profile) {
  return String(psOut || '').split(/\r?\n/).map(l => l.match(/^\s*(\d+)\s+(.*)$/)).filter(Boolean)
    .filter(m => isOurHeadless(m[2], profile)).map(m => Number(m[1]));
}

module.exports = { classify, flaggedItems, isOurHeadless, headlessPidsFromPs };
