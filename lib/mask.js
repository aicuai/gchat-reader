// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Masks secrets (tokens, passwords, private keys) in our output.
// Prevents a token pasted into Chat from being stored as-is in listings or the inbox. Only local output is masked;
// nothing in Chat is changed. To add a rule, append [regex, replacement] to MASK_RULES.
const MASK_RULES = [
  [/ATATT[0-9A-Za-z_\-=]{20,}/g, '[masked:Atlassian token]'],
  [/\b(gh[pousr]_[0-9A-Za-z]{20,})/g, '[masked:GitHub token]'],
  [/\bxox[abposr]-[0-9A-Za-z-]{10,}/g, '[masked:Slack token]'],
  [/\bAIza[0-9A-Za-z_\-]{30,}/g, '[masked:Google API key]'],
  [/\bATBB[0-9A-Za-z_\-]{20,}/g, '[masked:Bitbucket app password]'],
  [/\bya29\.[0-9A-Za-z_\-]{20,}/g, '[masked:Google OAuth token]'],
  [/\b1\/\/0[0-9A-Za-z_\-]{20,}/g, '[masked:Google refresh token]'],
  [/\beyJ[0-9A-Za-z_\-]{10,}\.eyJ[0-9A-Za-z_\-]{10,}\.[0-9A-Za-z_\-]{10,}/g, '[masked:JWT]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[masked:AWS access key]'],
  [/\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}/g, '[masked:Stripe key]'],
  [/\bwhsec_[0-9A-Za-z]{16,}/g, '[masked:webhook secret]'],
  [/(\bBearer\s+)(?!\[masked)[A-Za-z0-9._\-]{20,}/g, '$1[masked]'],
  [/(\bhttps?:\/\/[^\s:@\/]+:)(?!\[masked)[^\s@\/]+@/g, '$1[masked]@'],
  // "token" in English or Japanese katakana (\u30c8\u30fc\u30af\u30f3), followed by an ASCII or full-width colon or =
  [/((?:\u30c8\u30fc\u30af\u30f3|token|secret)\s*[:：=]\s*)(?!\[masked)\S+/g, '$1[masked]'],
  [/\bsk-[A-Za-z0-9_\-]{20,}/g, '[masked:API key]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[masked:private key]'],
  [/((?:TOKEN|SECRET|PASSWORD|PASSWD|PWD|API_?KEY|CLIENT_SECRET)[A-Z_]*\s*[=:]\s*)(?!\[masked)\S+/gi, '$1[masked]'],
  // the word password in English or Japanese katakana (\u30d1\u30b9\u30ef\u30fc\u30c9), followed by an ASCII or full-width colon
  [/((?:\u30d1\u30b9\u30ef\u30fc\u30c9|password)\s*[:\uff1a]\s*)(?!\[masked)\S+/gi, '$1[masked]'],
];
const mask = s => MASK_RULES.reduce((t, [re, rep]) => t.replace(re, rep), s || '');
const looksSensitive = s => MASK_RULES.some(([re]) => { re.lastIndex = 0; const hit = re.test(s || ''); re.lastIndex = 0; return hit; });

module.exports = { MASK_RULES, mask, looksSensitive };

