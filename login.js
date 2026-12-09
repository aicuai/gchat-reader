// Copyright (c) 2026 Akihiko SHIRAI (AICU Inc.). MIT License.
// Run once (and again whenever the login expires). A browser window opens; sign in with your Google account.
//   node login.js
const { launch, sleep, CHAT_URL } = require('./lib/browser');

(async () => {
  // If the daemon is using the same profile, stop it first
  await require('./lib/daemon-client').call('stop', {}, { timeout: 15000 }).then(() => sleep(3000), () => {});
  const browser = await launch({ headless: false });
  await sleep(2000);
  const page = await browser.newPage();
  await page.goto(CHAT_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  console.log('Sign in with your Google account in the browser window. It closes automatically when Chat appears (up to 10 minutes).');
  for (let i = 0; i < 300; i++) {
    await sleep(2000);
    if (!browser.connected) { console.error('The browser was closed. Run node login.js again.'); process.exit(1); }
    const u = page.url();
    if (u.startsWith('https://chat.google.com/') && !/accounts\.google\.com/.test(u)) {
      await sleep(5000); // wait for the list to load
      console.log('Logged in.');
      await browser.close();
      return;
    }
  }
  console.error('Chat did not appear within 10 minutes.');
  await browser.close();
  process.exit(1);
})();

