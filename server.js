// Event to playlist: tiny server with no dependencies (Node 18+).
// - POST /api/lineup     { url }            -> { title, artists, source }
// - GET  /api/top?artist=NAME&limit=5       -> Deezer top tracks
// - GET  /api/config                        -> public client config
// - GET  /auth/soundcloud, /auth/soundcloud/callback, POST /api/soundcloud/playlist
// Spotify runs fully in the browser (Authorization Code + PKCE).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { extractLineup } = require('./lib/lineup');
const { topTracks } = require('./lib/toptracks');
const sc = require('./lib/soundcloud');

const PORT = Number(process.env.PORT || 8787);
const BASE_URL = process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${PORT}`;
const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
const SC_ID = process.env.SOUNDCLOUD_CLIENT_ID || '';
const SC_SECRET = process.env.SOUNDCLOUD_CLIENT_SECRET || '';
const PUBLIC = path.join(__dirname, 'public');

const sessions = new Map(); // sid -> { scPkce, scToken }

function session(req, res) {
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
  let sid = m && sessions.has(m[1]) ? m[1] : null;
  if (!sid) {
    sid = crypto.randomBytes(18).toString('base64url');
    sessions.set(sid, {});
    res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Lax; Path=/`);
  }
  return sessions.get(sid);
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e6) throw new Error('Body too large');
  }
  return raw ? JSON.parse(raw) : {};
}

// Only fetch public http(s) pages, not local or private network addresses.
function checkEventUrl(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { throw new Error('Ce lien n\'est pas valide.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Seuls les liens http et https sont acceptés.');
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') ||
      /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(h) || h.includes(':')) {
    throw new Error('Cette adresse n\'est pas autorisée.');
  }
  return u.toString();
}

async function fetchPage(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; event-to-playlist/0.1)',
      'accept-language': 'en,fr;q=0.8',
      accept: 'text/html',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`La page de l\'événement a répondu HTTP ${res.status}.`);
  return res.text();
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.gz': 'application/octet-stream',
};

function serveStatic(req, res, pathname) {
  const file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    if (pathname.startsWith('/vendor/')) res.setHeader('cache-control', 'public, max-age=2592000');
    send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream');
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  try {
    if (req.method === 'GET' && url.pathname === '/api/config') {
      return send(res, 200, { spotifyClientId: SPOTIFY_CLIENT_ID, soundcloud: Boolean(SC_ID && SC_SECRET) });
    }
    if (url.pathname === '/api/lineup' && (req.method === 'POST' || req.method === 'GET')) {
      const eventUrl = req.method === 'GET' ? url.searchParams.get('url') : (await readJson(req)).url;
      const html = await fetchPage(checkEventUrl(eventUrl));
      return send(res, 200, extractLineup(html));
    }
    if (req.method === 'GET' && url.pathname === '/api/top') {
      const artist = (url.searchParams.get('artist') || '').trim();
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 5, 1), 20);
      if (!artist) return send(res, 400, { error: 'Missing artist' });
      return send(res, 200, await topTracks(artist, limit));
    }
    if (req.method === 'GET' && url.pathname === '/auth/soundcloud') {
      if (!SC_ID) return send(res, 400, { error: 'SoundCloud is not configured on this server.' });
      const s = session(req, res);
      s.scPkce = sc.newPkce();
      res.writeHead(302, { location: sc.authorizeUrl({ clientId: SC_ID, redirectUri: `${BASE_URL}/auth/soundcloud/callback`, ...s.scPkce }) });
      return res.end();
    }
    if (req.method === 'GET' && url.pathname === '/auth/soundcloud/callback') {
      const s = session(req, res);
      if (!s.scPkce || url.searchParams.get('state') !== s.scPkce.state) return send(res, 400, 'Login expired, try again.', 'text/plain');
      const tok = await sc.exchangeCode({
        clientId: SC_ID, clientSecret: SC_SECRET, redirectUri: `${BASE_URL}/auth/soundcloud/callback`,
        code: url.searchParams.get('code'), verifier: s.scPkce.verifier,
      });
      s.scToken = tok.access_token;
      delete s.scPkce;
      res.writeHead(302, { location: '/?resume=soundcloud' });
      return res.end();
    }
    if (req.method === 'POST' && url.pathname === '/api/soundcloud/playlist') {
      const s = session(req, res);
      if (!s.scToken) return send(res, 401, { error: 'Not logged in to SoundCloud' });
      const { title, songs } = await readJson(req);
      return send(res, 200, await sc.createPlaylist(s.scToken, String(title || 'Event playlist').slice(0, 100), (songs || []).slice(0, 200)));
    }
    if (req.method === 'GET') return serveStatic(req, res, url.pathname);
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 502, { error: e.message || String(e) });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Event to playlist running on ${BASE_URL}`));
}
module.exports = { server, checkEventUrl };
