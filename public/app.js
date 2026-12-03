// Event to playlist, browser side.
const $ = (id) => document.getElementById(id);
const state = { title: '', artists: [], results: [], config: {} };

const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function msg(el, text, kind = '') {
  el.hidden = !text;
  el.className = `msg ${kind}`;
  el.innerHTML = text || '';
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---------- Step 1: event ----------
$('event-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('lineup-btn');
  btn.disabled = true;
  msg($('event-msg'), 'Lecture de la page…');
  try {
    const data = await api('/api/lineup', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: $('event-url').value }),
    });
    if (!data.artists.length) {
      msg($('event-msg'), 'Pas de lineup trouvé sur cette page. Tape les artistes ci-dessous.', 'error');
      $('step-event').querySelector('details').open = true;
      return;
    }
    msg($('event-msg'), '');
    setArtists(data.title, data.artists);
  } catch (err) {
    const blocked = /HTTP (403|429)/.test(err.message);
    msg($('event-msg'), blocked
      ? 'Le site de l\'événement a refusé notre serveur. Utilise le favori magique ci-dessus, ou tape les artistes toi-même.'
      : esc(err.message), 'error');
    if (blocked) $('bm-help').open = true;
  } finally {
    btn.disabled = false;
  }
});

// Bookmarklet: runs on the event page in the person's own browser, collects
// links to /artists/<slug>, and comes back here with #t=title&a=name&a=name.
function bookmarkletCode() {
  const fn = function (origin) {
    const seen = new Set();
    const names = [];
    document.querySelectorAll('a[href*="/artists/"]').forEach(function (a) {
      const img = a.querySelector('img');
      let n = ((a.innerText || '').trim().split('\n')[0] || (img && img.alt) || '').trim();
      if (n && n.length < 80 && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); names.push(n); }
    });
    if (!names.length) { alert('Aucun artiste trouvé sur cette page.'); return; }
    const og = document.querySelector('meta[property="og:title"]');
    let t = (og && og.content) || document.title;
    if (/·\s*Shotgun/i.test(t)) t = t.replace(/\s*·\s*Shotgun.*$/i, '').replace(/,\s*[^,]*$/, '');
    const p = new URLSearchParams();
    p.set('t', t.trim());
    names.forEach(function (n) { p.append('a', n); });
    location.href = origin + '/#' + p.toString();
  };
  return `javascript:(${fn.toString()})(${JSON.stringify(location.origin)})`.replace(/\s*\n\s*/g, ' ');
}
$('bm-link').href = bookmarkletCode();
$('bm-link').addEventListener('click', (e) => { e.preventDefault(); alert('Glisse ce bouton dans ta barre de favoris, puis utilise-le sur une page Shotgun.'); });
$('bm-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(bookmarkletCode()); $('bm-copy').textContent = 'Code copié ✓'; }
  catch { prompt('Copie ce code :', bookmarkletCode()); }
});

function importFromHash() {
  if (!location.hash.includes('a=')) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  const names = p.getAll('a').map((s) => s.trim()).filter(Boolean);
  history.replaceState(null, '', location.pathname + location.search);
  if (!names.length) return false;
  setArtists(p.get('t') || 'Mon événement', names);
  return true;
}

$('manual-btn').addEventListener('click', () => {
  const names = $('manual').value.split(/\n|,/).map((s) => s.trim()).filter(Boolean);
  if (names.length) setArtists(state.title || 'Mon événement', names);
});

// ---------- Step 2: artists ----------
function setArtists(title, artists) {
  state.title = title || 'Event playlist';
  state.artists = [...new Set(artists)];
  $('playlist-name').value = state.title;
  $('step-artists').hidden = false;
  $('step-songs').hidden = true;
  $('step-export').hidden = true;
  renderArtists();
  $('step-artists').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderArtists() {
  $('artists').innerHTML = state.artists
    .map((a, i) => `<li>${esc(a)} <button type="button" aria-label="Retirer ${esc(a)}" data-i="${i}">×</button></li>`)
    .join('');
}
$('artists').addEventListener('click', (e) => {
  const i = e.target.dataset.i;
  if (i === undefined) return;
  state.artists.splice(Number(i), 1);
  renderArtists();
});
$('add-artist').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('add-artist-name').value.trim();
  if (name && !state.artists.includes(name)) state.artists.push(name);
  $('add-artist-name').value = '';
  renderArtists();
});
$('playlist-name').addEventListener('input', (e) => { state.title = e.target.value; });

// ---------- Step 3: songs ----------
async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

$('songs-btn').addEventListener('click', async () => {
  const btn = $('songs-btn');
  const limit = $('per-artist').value;
  btn.disabled = true;
  $('step-songs').hidden = false;
  $('songs').innerHTML = '<p class="muted">Recherche des titres…</p>';
  state.results = await mapLimit(state.artists, 4, async (name) => {
    try {
      const r = await api(`/api/top?artist=${encodeURIComponent(name)}&limit=${limit}`);
      r.tracks.forEach((t) => { t.on = true; });
      return r;
    } catch (err) {
      return { query: name, artist: null, tracks: [], error: err.message };
    }
  });
  btn.disabled = false;
  renderSongs();
  $('step-export').hidden = false;
});

function selectedSongs() {
  return state.results.flatMap((r) => r.tracks.filter((t) => t.on));
}

function renderSongs() {
  $('songs').innerHTML = state.results.map((r, ri) => {
    let note = '';
    if (r.error) note = `<div class="artist-note error">Erreur : ${esc(r.error)}</div>`;
    else if (!r.artist) note = '<div class="artist-note error">Introuvable sur Deezer, ignoré.</div>';
    else if (!r.exact) note = `<div class="artist-note">Trouvé : « ${esc(r.artist.name)} ». Vérifie que c'est le bon artiste.</div>`;
    const songs = r.tracks.map((t, ti) => `
      <li class="${t.on ? '' : 'off'}">
        <input type="checkbox" data-r="${ri}" data-t="${ti}" ${t.on ? 'checked' : ''} aria-label="Garder ${esc(t.title)}" />
        <span>${esc(t.title)}</span>
        ${t.preview ? `<button type="button" class="secondary" data-play="${esc(t.preview)}" aria-label="Écouter un extrait">▶</button>` : ''}
      </li>`).join('');
    return `<div class="artist-block"><div class="artist-name">${esc(r.query)}</div>${note}<ul class="songs">${songs}</ul></div>`;
  }).join('');
  $('song-count').textContent = `(${selectedSongs().length})`;
}

let audio;
$('songs').addEventListener('click', (e) => {
  const src = e.target.dataset.play;
  if (src) {
    if (audio && audio.src === src && !audio.paused) { audio.pause(); return; }
    if (audio) audio.pause();
    audio = new Audio(src);
    audio.play();
  }
});
$('songs').addEventListener('change', (e) => {
  const { r, t } = e.target.dataset;
  if (r === undefined) return;
  state.results[r].tracks[t].on = e.target.checked;
  e.target.closest('li').classList.toggle('off', !e.target.checked);
  $('song-count').textContent = `(${selectedSongs().length})`;
});

// ---------- Step 4: export ----------
const PENDING = 'e2p.pending';
function savePending(platform) {
  const songs = selectedSongs().map(({ title, artist }) => ({ title, artist }));
  sessionStorage.setItem(PENDING, JSON.stringify({ platform, title: state.title, songs }));
}
function takePending() {
  const raw = sessionStorage.getItem(PENDING);
  sessionStorage.removeItem(PENDING);
  return raw ? JSON.parse(raw) : null;
}

// Spotify: Authorization Code with PKCE, entirely in the browser.
const SPOTIFY_SCOPES = 'playlist-modify-private playlist-modify-public';
const spotifyRedirect = () => `${location.origin}/`;
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function spotifyLogin() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const st = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem('e2p.spotify', JSON.stringify({ verifier, state: st }));
  const q = new URLSearchParams({
    client_id: state.config.spotifyClientId, response_type: 'code', redirect_uri: spotifyRedirect(),
    scope: SPOTIFY_SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state: st,
  });
  location.href = `https://accounts.spotify.com/authorize?${q}`;
}

async function spotifyToken(code, returnedState) {
  const saved = JSON.parse(sessionStorage.getItem('e2p.spotify') || '{}');
  sessionStorage.removeItem('e2p.spotify');
  if (!saved.state || returnedState !== saved.state) throw new Error('Connexion Spotify expirée, réessaie.');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: spotifyRedirect(),
      client_id: state.config.spotifyClientId, code_verifier: saved.verifier,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || 'Spotify login failed');
  return data.access_token;
}

async function spotify(token, path, opts = {}) {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    ...opts, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  });
  if (res.status === 429) {
    const wait = Number(res.headers.get('retry-after') || 2) * 1000;
    await new Promise((r) => setTimeout(r, wait));
    return spotify(token, path, opts);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data.error && data.error.message) || `Spotify HTTP ${res.status}`);
  return data;
}

async function spotifyFind(token, song) {
  const queries = [`track:${song.title} artist:${song.artist}`, `${song.artist} ${song.title}`];
  for (const q of queries) {
    const data = await spotify(token, `/search?type=track&limit=5&q=${encodeURIComponent(q)}`);
    const items = (data.tracks && data.tracks.items) || [];
    const hit = items.find((t) => t.artists.some((a) => norm(a.name) === norm(song.artist)));
    if (hit) return hit.uri;
  }
  return null;
}

async function spotifyCreate(token, pending) {
  const out = $('export-msg');
  const uris = [];
  const missing = [];
  let i = 0;
  for (const song of pending.songs) {
    msg(out, `Recherche sur Spotify… ${++i}/${pending.songs.length}`);
    const uri = await spotifyFind(token, song);
    if (uri) uris.push(uri); else missing.push(song);
  }
  msg(out, 'Création de la playlist…');
  const pl = await spotify(token, '/me/playlists', {
    method: 'POST',
    body: JSON.stringify({ name: pending.title, public: false, description: 'Made with Event to playlist' }),
  });
  for (let k = 0; k < uris.length; k += 100) {
    await spotify(token, `/playlists/${pl.id}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(k, k + 100) }) });
  }
  showDone('Spotify', pl.external_urls && pl.external_urls.spotify, uris.length, missing);
}

function showDone(platform, link, added, missing) {
  const miss = missing.length
    ? `<br><span class="muted">Introuvables sur ${platform} : ${missing.map((s) => esc(`${s.artist} – ${s.title}`)).join(', ')}</span>` : '';
  msg($('export-msg'), `C'est fait : ${added} titres ajoutés. ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Ouvrir sur ${platform}</a>` : ''}${miss}`, 'ok');
}

$('to-spotify').addEventListener('click', () => {
  if (!state.config.spotifyClientId) {
    return msg($('export-msg'), 'Spotify n\'est pas configuré sur ce serveur.', 'error');
  }
  if (!selectedSongs().length) return msg($('export-msg'), 'Aucun titre sélectionné.', 'error');
  savePending('spotify');
  spotifyLogin();
});

$('to-soundcloud').addEventListener('click', () => {
  if (!state.config.soundcloud) {
    return msg($('export-msg'), 'SoundCloud n\'est pas configuré sur ce serveur.', 'error');
  }
  if (!selectedSongs().length) return msg($('export-msg'), 'Aucun titre sélectionné.', 'error');
  savePending('soundcloud');
  location.href = '/auth/soundcloud';
});

async function soundcloudCreate(pending) {
  msg($('export-msg'), 'Création de la playlist SoundCloud… ça peut prendre une minute.');
  const r = await api('/api/soundcloud/playlist', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: pending.title, songs: pending.songs }),
  });
  showDone('SoundCloud', r.url, r.added, r.missing);
}

// Deezer closed new API apps, so the playlist goes through Tune My Music
// (Deezer's own recommended transfer tool): copy "Artist - Title" lines,
// open its free-text-to-Deezer page, and show the steps.
const TMM_URL = 'https://www.tunemymusic.com/transfer/freetext-to-deezer';
const songListText = () => selectedSongs().map((s) => `${s.artist} - ${s.title}`).join('\n');

async function copyList() {
  try { await navigator.clipboard.writeText(songListText()); return true; } catch { return false; }
}

$('to-deezer').addEventListener('click', async () => {
  const n = selectedSongs().length;
  if (!n) return msg($('export-msg'), 'Aucun titre sélectionné.', 'error');
  window.open(TMM_URL, '_blank', 'noopener');
  const copied = await copyList();
  $('deezer-steps').hidden = false;
  $('deezer-extra').hidden = false;
  msg($('export-msg'), copied
    ? `${n} titres copiés dans le presse-papiers.`
    : 'Le navigateur a bloqué la copie : clique sur « Copier à nouveau » ou télécharge la liste.', copied ? 'ok' : 'error');
});
$('copy-again').addEventListener('click', async () => {
  const ok = await copyList();
  msg($('export-msg'), ok ? `${selectedSongs().length} titres copiés.` : 'Copie impossible, télécharge la liste.', ok ? 'ok' : 'error');
});
$('download-txt').addEventListener('click', () => {
  const blob = new Blob([songListText() + '\n'], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(state.title || 'playlist').replace(/[^\w\- ]+/g, '').trim() || 'playlist'}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------- Startup: config + resume after a login redirect ----------
(async function init() {
  try { state.config = await api('/api/config'); } catch { state.config = {}; }
  $('to-spotify').hidden = !state.config.spotifyClientId;
  $('to-soundcloud').hidden = !state.config.soundcloud;
  if (importFromHash()) return;
  const params = new URLSearchParams(location.search);
  const isSpotify = params.has('code') || (params.has('error') && sessionStorage.getItem('e2p.spotify'));
  const isSoundcloud = params.get('resume') === 'soundcloud';
  if (!isSpotify && !isSoundcloud) return;
  const pending = takePending();
  history.replaceState(null, '', '/');
  if (!pending) return;
  $('step-export').hidden = false;
  try {
    if (isSpotify) {
      if (params.has('error')) throw new Error('Connexion Spotify annulée.');
      await spotifyCreate(await spotifyToken(params.get('code'), params.get('state')), pending);
    } else {
      await soundcloudCreate(pending);
    }
  } catch (err) {
    msg($('export-msg'), esc(err.message), 'error');
  }
})();
