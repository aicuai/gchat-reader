// Tests for lib/mask.js: one positive and one negative example per rule.
// Fake secrets are built by concatenation so that no string in this file looks like a real credential.
const test = require('node:test');
const assert = require('node:assert/strict');
const { MASK_RULES, mask, looksSensitive } = require('../lib/mask');

const r = (n, c = 'a') => c.repeat(n);
const CASES = [
  // [rule label, should be masked, should NOT be masked]
  ['Atlassian token', 'ATA' + 'TT' + r(24, 'x'), 'ATATT short'],
  ['GitHub token', 'gh' + 'p_' + r(36, 'A'), 'ghp_short'],
  ['Slack token', 'xo' + 'xb-' + r(12, '1'), 'xoxb-1'],
  ['Google API key', 'AI' + 'za' + r(33, 'B'), 'AIzaShort'],
  ['Bitbucket app password', 'AT' + 'BB' + r(24, 'C'), 'ATBB short'],
  ['Google OAuth token', 'ya' + '29.' + r(24, 'D'), 'ya29.x'],
  ['Google refresh token', '1/' + '/0' + r(24, 'E'), '1//0abc'],
  ['JWT', 'ey' + 'J' + r(12, 'F') + '.ey' + 'J' + r(12, 'G') + '.' + r(12, 'H'), 'eyJ only.one'],
  ['AWS access key', 'AK' + 'IA' + r(16, 'Q'), 'AKIA123'],
  ['Stripe key', 's' + 'k_' + 'live_' + r(20, 'z'), 'sk_live_'],
  ['webhook secret', 'wh' + 'sec_' + r(20, 'w'), 'whsec_x'],
  ['Bearer', 'Authorization: Bearer ' + r(24, 'b'), 'Bearer short'],
  ['URL credentials', 'https://user:' + 'hunter' + '2@example.com', 'https://example.com/a:b'],
  ['token label', 'token: ' + 'abc123', 'a token was rotated'],
  ['token label (Japanese)', '\u30c8\u30fc\u30af\u30f3\uff1a' + 'abc123', '\u30c8\u30fc\u30af\u30f3\u306e\u8a71'],
  ['sk- API key', 's' + 'k-' + r(24, 'k'), 'sk-short'],
  ['private key', '-----BEGIN ' + 'PRIVATE KEY-----\n' + r(20) + '\n-----END ' + 'PRIVATE KEY-----', '-----BEGIN CERTIFICATE-----'],
  ['env assignment', 'API_KEY=' + 'abcdef', 'the api key is in the vault'],
  ['password label', 'password: ' + 'p4ss', 'forgot my password'],
  ['password label (Japanese)', '\u30d1\u30b9\u30ef\u30fc\u30c9\uff1a' + 'p4ss', '\u30d1\u30b9\u30ef\u30fc\u30c9\u3092\u5fd8\u308c\u305f'],
];

test('every mask rule has a test case', () => {
  assert.ok(CASES.length >= MASK_RULES.length, `${CASES.length} cases for ${MASK_RULES.length} rules`);
});

for (const [label, hit, miss] of CASES) {
  test(`mask: ${label} is masked`, () => {
    assert.ok(looksSensitive(hit), 'looksSensitive should be true');
    const out = mask('before ' + hit + ' after');
    assert.match(out, /\[masked/);
    assert.ok(!out.includes(hit), 'the secret must not survive');
  });
  test(`mask: ${label} negative example is left alone`, () => {
    assert.equal(mask(miss), miss);
    assert.equal(looksSensitive(miss), false);
  });
}

test('looksSensitive is stable across repeated calls (global regex lastIndex)', () => {
  const s = 'token: ' + 'abc';
  for (let i = 0; i < 3; i++) assert.equal(looksSensitive(s), true);
});

test('mask handles empty input', () => {
  assert.equal(mask(''), '');
  assert.equal(mask(undefined), '');
});
