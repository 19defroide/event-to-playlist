// End-to-end with the event page, Deezer (server side) and Spotify mocked.
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;

(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'stub-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), BASE_URL: BASE, SPOTIFY_CLIENT_ID: process.env.WITH_SPOTIFY ? 'test-client' : '' }, stdio: 'inherit',
  });
  await new Promise((r) => setTimeout(r, 600));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 400, height: 800 } });
  await ctx.route('https://www.tunemymusic.com/**', (r) => r.fulfill({ body: 'tmm' }));
  const page = await ctx.newPage();
  const names = async () => page.$$eval('.artist-name', (els) => els.map((e) => e.textContent.trim()));
  try {
    // 1. A link that the server can read.
    await page.goto(BASE);
    if (!(await page.isHidden('#to-spotify'))) throw new Error('spotify should be hidden');
    await page.fill('#event-input', 'https://shotgun.live/en/events/automatic-26');
    await page.click('#go-btn');
    await page.waitForSelector('.songs li');
    console.log('from link:', await names());
    if ((await names()).length !== 4) throw new Error('link lineup');

    // 2. Pasted names (what people do when Shotgun blocks the server).
    await page.goto(BASE);
    await page.fill('#event-input', 'Lineup\nPeggy Gou\n- Bicep, Charlotte de Witte b2b Amelie Lens\nhttps://x.y\nBicep');
    await page.click('#go-btn');
    await page.waitForFunction(() => document.querySelectorAll('.songs li').length === 20);
    console.log('from text:', await names(), '|', await page.textContent('#song-count'));
    if ((await names()).join('|') !== 'Peggy Gou|Bicep|Charlotte de Witte|Amelie Lens') throw new Error('text parse');

    // Remove an artist, add one, change songs per artist.
    await page.click('[data-remove="1"]');
    await page.fill('#add-artist-name', 'Daft Punk');
    await page.click('#add-artist button');
    await page.waitForFunction(() => document.querySelectorAll('.songs li').length === 20);
    await page.selectOption('#per-artist', '3');
    await page.waitForFunction(() => document.querySelectorAll('.songs li').length === 12);
    console.log('after edits:', await names(), '|', await page.textContent('#song-count'));

    // 3. Deezer button.
    const popup = page.waitForEvent('popup');
    await page.click('#to-deezer');
    console.log('popup:', (await popup).url());
    await page.waitForSelector('#export-msg.ok');
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    console.log('clipboard lines:', clip.split('\n').length, '| first:', clip.split('\n')[0]);
    if (clip.split('\n').length !== 12) throw new Error('clipboard');
    await page.screenshot({ path: path.join(__dirname, 'mobile.png'), fullPage: true });

    // 4. Screenshot of a lineup, read in the browser.
    await page.goto(BASE);
    await page.setInputFiles('#shot-input', path.join(__dirname, 'fixture-lineup.png'));
    await page.waitForSelector('#event-msg.ok', { timeout: 90000 });
    const ocr = await names();
    console.log('from screenshot:', ocr);
    if (!ocr.includes('Francesco Del Garda') || ocr.length < 8 || ocr.some((n) => /suivre|lineup|€|23:59/i.test(n))) throw new Error('ocr');
    await page.screenshot({ path: path.join(__dirname, 'ocr.png'), fullPage: true });

    // 5. Blocked link: shows the "paste names" message.
    await page.goto(BASE);
    await page.fill('#event-input', 'https://blocked.example/events/x');
    await page.click('#go-btn');
    await page.waitForSelector('#event-msg.error');
    console.log('blocked msg:', (await page.textContent('#event-msg')).slice(0, 60));
    console.log('E2E OK');
  } catch (e) {
    console.error('E2E FAILED', e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
})();
