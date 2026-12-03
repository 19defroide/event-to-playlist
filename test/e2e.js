// End-to-end: Shotgun link -> lineup -> songs -> Spotify playlist (Spotify mocked).
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;

(async () => {
  const srv = spawn(process.execPath, ['-r', path.join(__dirname, 'stub-fetch.js'), path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), BASE_URL: BASE, SPOTIFY_CLIENT_ID: 'test-client' }, stdio: 'inherit',
  });
  await new Promise((r) => setTimeout(r, 600));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await ctx.route('https://www.tunemymusic.com/**', (r) => r.fulfill({ body: 'tmm' }));
  const added = [];
  let createdName;
  await page.route('https://accounts.spotify.com/authorize?**', (route) => {
    const u = new URL(route.request().url());
    route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}?code=abc&state=${u.searchParams.get('state')}` } });
  });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://accounts.spotify.com/api/token', (route) => route.fulfill({ headers: cors, json: { access_token: 'tok' } }));
  await page.route('https://api.spotify.com/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ headers: cors });
    const u = new URL(req.url());
    if (u.pathname === '/v1/search') {
      const q = u.searchParams.get('q');
      const artist = /artist:(.*)$/.exec(q);
      const name = artist ? artist[1] : '';
      const items = name === 'Krol' ? [] : [{ uri: `spotify:track:${encodeURIComponent(q)}`, artists: [{ name }] }];
      return route.fulfill({ headers: cors, json: { tracks: { items } } });
    }
    if (u.pathname === '/v1/me/playlists') {
      createdName = JSON.parse(req.postData()).name;
      return route.fulfill({ headers: cors, json: { id: 'pl1', external_urls: { spotify: 'https://open.spotify.com/playlist/pl1' } } });
    }
    if (u.pathname === '/v1/playlists/pl1/items') { added.push(...JSON.parse(req.postData()).uris); return route.fulfill({ headers: cors, json: { snapshot_id: 's' } }); }
    route.fulfill({ status: 404, headers: cors, json: {} });
  });
  try {
    // Bookmarklet: run it on a fake Shotgun page, check it lands back here with the lineup.
    await page.goto(BASE);
    const code = await page.getAttribute('#bm-link', 'href');
    await page.route('https://shotgun.live/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: require('./fixtures').shotgunLinks }));
    await page.goto('https://shotgun.live/en/events/automatic-26');
    await page.evaluate(code.replace(/^javascript:/, ''));
    await page.waitForURL(BASE + '/**');
    await page.waitForSelector('#artists li');
    const bm = await page.$$eval('#artists li', (els) => els.map((e) => e.firstChild.textContent.trim()));
    console.log('bookmarklet artists:', bm, '| title:', await page.inputValue('#playlist-name'));
    if (bm.length !== 4) throw new Error('bookmarklet');
    await page.goto(BASE);
    await page.fill('#event-url', 'https://shotgun.live/en/events/automatic-26');
    await page.click('#lineup-btn');
    await page.waitForSelector('#artists li');
    const artists = await page.$$eval('#artists li', (els) => els.map((e) => e.firstChild.textContent.trim()));
    console.log('artists:', artists);
    await page.selectOption('#per-artist', '3');
    await page.click('#songs-btn');
    await page.waitForSelector('.songs li');
    await page.locator('.songs input').first().uncheck();
    console.log('selected:', await page.textContent('#song-count'));
    // Deezer path: copies the list and opens Tune My Music.
    const popup = page.waitForEvent('popup');
    await page.click('#to-deezer');
    console.log('popup:', (await popup).url());
    await page.waitForSelector('#export-msg.ok');
    console.log('deezer msg:', await page.textContent('#export-msg'));
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    console.log('clipboard lines:', clip.split('\n').length, '| first:', clip.split('\n')[0]);
    if (clip.split('\n').length !== 11) throw new Error('clipboard count');
    await page.screenshot({ path: path.join(__dirname, 'deezer.png'), fullPage: true });
    page.on('console', (m) => console.log('console:', m.text())); page.on('framenavigated', (f) => f === page.mainFrame() && console.log('nav:', f.url()));
    await page.click('#to-spotify');
    await page.waitForSelector('#export-msg.ok', { timeout: 10000 });
    console.log('result:', (await page.textContent('#export-msg')).trim());
    console.log('playlist name:', createdName, '| uris added:', added.length);
    await page.screenshot({ path: path.join(__dirname, 'done.png'), fullPage: true });
    if (artists.length !== 4 || added.length !== 8) throw new Error('unexpected counts');
    console.log('E2E OK');
  } catch (e) {
    console.error('E2E FAILED', e.message); console.log('msg:', await page.textContent('#export-msg'));
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.kill();
  }
})();
