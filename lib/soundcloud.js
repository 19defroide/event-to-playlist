// SoundCloud: OAuth 2.1 Authorization Code + PKCE (needs client secret, so it
// runs on the server). API keys need a SoundCloud Artist Pro subscription.
const crypto = require('node:crypto');

const AUTH = 'https://secure.soundcloud.com';
const API = 'https://api.soundcloud.com';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function newPkce() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, state: b64url(crypto.randomBytes(16)) };
}

function authorizeUrl({ clientId, redirectUri, challenge, state }) {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTH}/authorize?${q}`;
}

async function exchangeCode({ clientId, clientSecret, redirectUri, code, verifier }) {
  const res = await fetch(`${AUTH}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`SoundCloud token HTTP ${res.status}`);
  return res.json();
}

async function api(token, path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { accept: 'application/json', 'content-type': 'application/json', Authorization: `OAuth ${token}`, ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`SoundCloud ${path} HTTP ${res.status}`);
  return res.json();
}

// Search each song on SoundCloud and create a private playlist.
async function createPlaylist(token, title, songs) {
  const found = [];
  const missing = [];
  for (const s of songs) {
    const q = encodeURIComponent(`${s.artist} ${s.title}`);
    const res = await api(token, `/tracks?q=${q}&limit=5`);
    const list = Array.isArray(res) ? res : res.collection || [];
    const hit = list[0];
    if (hit) found.push(hit.id);
    else missing.push(s);
  }
  const playlist = await api(token, '/playlists', {
    method: 'POST',
    body: JSON.stringify({ playlist: { title, sharing: 'private', tracks: found.map((id) => ({ id })) } }),
  });
  return { url: playlist.permalink_url, added: found.length, missing };
}

module.exports = { newPkce, authorizeUrl, exchangeCode, createPlaylist };
