// Preload for the e2e test: fake the event page and Deezer API (no network).
const fx = require('./fixtures');
const real = globalThis.fetch;
const json = (b) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('https://blocked.example/')) return new Response('', { status: 429 });
  if (u.startsWith('https://shotgun.live/')) return new Response(fx.shotgunLinks, { headers: { 'content-type': 'text/html' } });
  const s = /search\/artist\?q=([^&]+)/.exec(u);
  if (s) { const n = decodeURIComponent(s[1]); return json({ data: [{ id: n.length, name: n, nb_fan: 1 }] }); }
  const t = /artist\/(\d+)\/top\?limit=(\d+)/.exec(u);
  if (t) return json({ data: Array.from({ length: Number(t[2]) }, (_, i) => ({ id: i, title: `Song ${i + 1}`, link: 'https://deezer.com', preview: '', duration: 200 })) });
  return real(url, opts);
};
