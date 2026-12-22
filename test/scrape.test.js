// DOM reading (lib/scrape.js) against synthetic HTML fixtures in a real headless browser, offline.
// innerText depends on real layout, so a browser is needed. Skipped when none is installed
// (set GCHAT_TEST_BROWSER to a browser executable to pick one).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const scrape = require('../lib/scrape');
const cfg = require('../lib/config').load();

const exe = process.env.GCHAT_TEST_BROWSER || cfg.browserPath;
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
let browser, page;

test.before(async () => {
  if (!exe) return;
  const puppeteer = require('puppeteer-core');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gchat-fixture-'));
  // Linux CI runners: no user-namespace sandbox and a small /dev/shm can stall the first launch, and a cold start can
  // take longer than puppeteer's 30 s default.
  const linux = process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : [];
  browser = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: dir, timeout: 120000, args: ['--no-first-run', '--no-default-browser-check', ...linux] });
  page = await browser.newPage();
  // Offline: the fixtures are self-contained, and every network request is blocked.
  await page.setRequestInterception(true);
  page.on('request', r => r.abort());
});
test.after(async () => { if (browser) await browser.close(); });

const skip = exe ? false : 'no Edge or Chrome found';

test('fixture: conversation list (Home + left navigation)', { skip }, async () => {
  await page.setContent(fixture('home.html'));
  const items = await page.evaluate(scrape.conversations, 40);
  assert.deepEqual(items.map(i => [i.group, i.topic, i.type, i.unread]), [
    ['dm/DM0001', '', 'dm', false],
    ['space/SPACE001', 'TOPIC01', 'space', true],
    ['space/APP001', '', 'app', false],
    ['space/NAVONLY1', '', 'space', true],
    ['dm/DMNAV1', '', 'dm', false],
  ]);
  const team = items.find(i => i.group === 'space/SPACE001');
  assert.equal(team.name, 'Team Example');
  assert.equal(team.preview, 'Alice Example: Weekly report is ready');
  assert.equal(items[0].preview, 'Thanks, @Carol Example see you');
  assert.equal(items.find(i => i.group === 'space/NAVONLY1').name, 'Nav Room');
  assert.equal((await page.evaluate(scrape.conversations, 2)).length, 2);
});

test('fixture: space view (topics, senders, links, attachments, reply counts)', { skip }, async () => {
  await page.setContent(fixture('space.html'));
  const topics = await page.evaluate(scrape.messages, 'div[role=main][data-group-id$="/SPACE001"] [data-topic-id][data-is-detailed-thread-view=false]');
  assert.equal(topics.length, 3);
  const [t1, t2, t3] = topics;
  assert.deepEqual([t1.topic, t1.replies, t1.unreadReplies, t1.lastReply], ['TOPIC01', 3, 2, 'Monday']);
  const m = t1.messages[0];
  assert.deepEqual([m.id, m.sender, m.email, m.self, m.time], ['MSG001', 'Alice Example', 'alice@example.com', false, 1767225600000]);
  assert.match(m.text, /^Weekly report is ready\.\nPlease review the report\.\nThanks @Bob Example/);
  assert.deepEqual(m.links, ['https://example.com/report']);
  assert.deepEqual(m.attachments, ['Attachment: plan.pdf']);
  const me = t2.messages[0];
  assert.equal(me.self, true);
  assert.deepEqual(me.links, [], 'a link already visible in the text is not repeated');
  assert.equal(me.attachments.length, 1, 'the Japanese attachment label is recognised');
  assert.equal(t3.system, 'Space update: Someone changed the space name');
});

test('fixture: thread view reads only the detailed thread', { skip }, async () => {
  await page.setContent(fixture('thread.html'));
  const topics = await page.evaluate(scrape.messages, '[data-topic-id="TOPIC01"][data-is-detailed-thread-view=true]');
  const msgs = topics.flatMap(t => t.messages);
  assert.deepEqual(msgs.map(m => m.id), ['MSG001', 'MSG010', 'MSG011']);
  assert.equal(msgs[1].text, 'Reply one', 'zero-width spaces are removed');
});

test('fixture: an unknown page structure reads as empty, not as an error', { skip }, async () => {
  await page.setContent('<html><body><div>Chat changed its layout</div></body></html>');
  assert.deepEqual(await page.evaluate(scrape.conversations, 40), []);
  assert.deepEqual(await page.evaluate(scrape.messages, '[data-topic-id]'), []);
});
