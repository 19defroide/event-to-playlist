const test = require('node:test');
const assert = require('node:assert');
const { extractLineup } = require('../lib/lineup');
const { topTracks } = require('../lib/toptracks');
const { checkEventUrl } = require('../server');
const fx = require('./fixtures');

test('Shotgun artist links', () => {
  const r = extractLineup(fx.shotgunLinks);
  assert.strictEqual(r.source, 'artist-links');
  assert.deepStrictEqual(r.artists, ['Francesco Del Garda', 'Onur Özer', 'Lamache', 'Krol']);
  assert.strictEqual(r.title, 'Automatic : Francesco Del Garda, Onur Özer, Lamache & More');
});
test('JSON-LD performers', () => {
  assert.deepStrictEqual(extractLineup(fx.jsonLd).artists, ['Bicep', 'Peggy Gou']);
});
test('__NEXT_DATA__ lineup', () => {
  assert.deepStrictEqual(extractLineup(fx.nextData).artists, ['Charlotte de Witte', 'Amelie Lens']);
});
test('URL guard', () => {
  assert.ok(checkEventUrl('https://shotgun.live/en/events/a'));
  for (const bad of ['http://localhost:1', 'http://127.0.0.1/', 'file:///etc/passwd', 'http://192.168.1.1', 'nope'])
    assert.throws(() => checkEventUrl(bad));
});
test('Deezer top tracks picks exact artist with most fans', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    const body = url.includes('/search/artist')
      ? { data: [{ id: 1, name: 'Onur Ozer Tribute', nb_fan: 9 }, { id: 2, name: 'Onur Özer', nb_fan: 50 }, { id: 3, name: 'ONUR ÖZER', nb_fan: 5 }] }
      : { data: [{ id: 10, title: 'Eleven', link: 'l', preview: 'p', duration: 300, artist: { name: 'Onur Özer' } }] };
    return { ok: true, json: async () => body };
  };
  const r = await topTracks('Onur Özer', 3, fake);
  assert.strictEqual(r.artist.id, 2);
  assert.ok(r.exact);
  assert.match(calls[1], /artist\/2\/top\?limit=3/);
  assert.strictEqual(r.tracks[0].title, 'Eleven');
});
