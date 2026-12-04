// Event to playlist, browser side.
const $ = (id) => document.getElementById(id);
const state = { title: '', results: [], config: {} };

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

// ---------- One box: a link or artist names ----------
const JUNK = /^(line-?up|artistes?|artists?|suivre|follow|following|abonné|voir plus|see more|\d+)$/i;
function parseArtists(text) {
  const seen = new Set();
  return text
    .split(/\n|,|;|•|\||\s\/\s|\s+b2b\s+/i)
    .map((s) => s.replace(/^[\s\-–*·]+/, '').trim())
    .filter((s) => s && s.length <= 60 && !/^https?:\/\//i.test(s) && !JUNK.test(s))
    .filter((s) => { const k = norm(s); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

const isLink = (text) => /^https?:\/\/\S+$/i.test(text.trim());

$('event-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('event-input').value.trim();
  if (!text) return;
  const btn = $('go-btn');
  btn.disabled = true;
  try {
    if (!isLink(text)) {
      msg($('event-msg'), '');
      return start('Mon événement', parseArtists(text));
    }
    msg($('event-msg'), 'Lecture du lineup…');
    let data = null;
    try {
      data = await api('/api/lineup', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: text }),
      });
    } catch { /* blocked or unreachable: ask for names below */ }
    if (!data || !data.artists.length) {
      msg($('event-msg'), /shotgun\./i.test(text)
        ? 'Shotgun ne nous laisse pas lire ce lien. Envoie plutôt une capture d\'écran du lineup (bouton du haut).'
        : 'Ce site ne nous laisse pas lire son lineup. Envoie une capture d\'écran du lineup, ou colle les noms des artistes.', 'error');
      $('event-input').value = '';
      $('event-input').focus();
      return;
    }
    msg($('event-msg'), '');
    await start(data.title, data.artists);
  } finally {
    btn.disabled = false;
  }
});

async function start(title, artists) {
  if (!artists.length) return msg($('event-msg'), 'Aucun nom d\'artiste trouvé.', 'error');
  state.title = title || 'Mon événement';
  $('playlist-name').value = state.title;
  state.results = artists.map((name) => ({ query: name, loading: true, tracks: [] }));
  $('step-songs').hidden = false;
  $('step-export').hidden = false;
  $('deezer-steps').hidden = true;
  $('deezer-extra').hidden = true;
  msg($('export-msg'), '');
  renderSongs();
  $('step-songs').scrollIntoView({ behavior: 'smooth', block: 'start' });
  await loadSongs(state.results);
}

// ---------- Songs ----------
async function mapLimit(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i]); }
  }));
}

async function loadSongs(entries) {
  const limit = $('per-artist').value;
  entries.forEach((r) => { r.loading = true; });
  renderSongs();
  await mapLimit(entries, 4, async (r) => {
    try {
      const data = await api(`/api/top?artist=${encodeURIComponent(r.query)}&limit=${limit}`);
      Object.assign(r, data, { loading: false, error: null });
      r.tracks.forEach((t) => { t.on = true; });
    } catch (err) {
      Object.assign(r, { loading: false, error: err.message, tracks: [] });
    }
    renderSongs();
  });
}

function selectedSongs() {
  return state.results.flatMap((r) => r.tracks.filter((t) => t.on));
}

function renderSongs() {
  $('songs').innerHTML = state.results.map((r, ri) => {
    let note = '';
    if (r.loading) note = '<div class="muted">Recherche…</div>';
    else if (r.error) note = `<div class="artist-note error">Erreur : ${esc(r.error)}</div>`;
    else if (!r.artist) note = '<div class="artist-note error">Introuvable sur Deezer.</div>';
    else if (!r.exact) note = `<div class="artist-note">Trouvé : « ${esc(r.artist.name)} ». Vérifie que c'est le bon artiste.</div>`;
    const songs = r.tracks.map((t, ti) => `
      <li class="${t.on ? '' : 'off'}">
        <input type="checkbox" data-r="${ri}" data-t="${ti}" ${t.on ? 'checked' : ''} aria-label="Garder ${esc(t.title)}" />
        <span>${esc(t.title)}</span>
        ${t.preview ? `<button type="button" class="secondary play" data-play="${esc(t.preview)}" aria-label="Écouter un extrait">▶</button>` : ''}
      </li>`).join('');
    return `<div class="artist-block">
      <div class="artist-head"><span class="artist-name">${esc(r.query)}</span>
        <button type="button" class="remove" data-remove="${ri}" aria-label="Retirer ${esc(r.query)}">×</button></div>
      ${note}<ul class="songs">${songs}</ul></div>`;
  }).join('');
  $('song-count').textContent = `${selectedSongs().length} titres`;
}

let audio;
$('songs').addEventListener('click', (e) => {
  const rm = e.target.dataset.remove;
  if (rm !== undefined) { state.results.splice(Number(rm), 1); return renderSongs(); }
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
  $('song-count').textContent = `${selectedSongs().length} titres`;
});
$('per-artist').addEventListener('change', () => loadSongs(state.results));
$('playlist-name').addEventListener('input', (e) => { state.title = e.target.value; });
$('add-artist').addEventListener('submit', (e) => {
  e.preventDefault();
  const names = parseArtists($('add-artist-name').value)
    .filter((n) => !state.results.some((r) => norm(r.query) === norm(n)));
  $('add-artist-name').value = '';
  const added = names.map((query) => ({ query, loading: true, tracks: [] }));
  state.results.push(...added);
  loadSongs(added);
});

// ---------- Screenshot -> names (OCR runs in the browser) ----------
const OCR_JUNK = /(€|\$|£|\b\d{1,2}[:h.]\d{2}\b|\b(lun|mar|mer|jeu|ven|sam|dim|mon|tue|wed|thu|fri|sat|sun)\.?\s+\d|tickets?|billets?|à partir|from\s|partager|share|lineup|line-up)/i;
const OCR_WORDS = /^(suivre|suivi|follow|following|abonné|voir plus|voir tout|see more|show more|see all|artistes?|artists?|djs?|live|b2b|\W+)$/i;

function namesFromOcr(text) {
  return text.split('\n')
    .map((l) => l.replace(/[|_~=«»“”"]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2 && l.length <= 40 && /\p{L}/u.test(l) && !OCR_JUNK.test(l) && !OCR_WORDS.test(l));
}

let tesseractLoad;
function loadTesseract() {
  tesseractLoad = tesseractLoad || new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = '/vendor/tesseract.min.js';
    sc.onload = () => resolve(window.Tesseract);
    sc.onerror = () => reject(new Error('Impossible de charger la lecture d\'image.'));
    document.head.appendChild(sc);
  });
  return tesseractLoad;
}

$('shot-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  msg($('event-msg'), 'Lecture de la capture… (la première fois prend ~10 secondes)');
  try {
    const T = await loadTesseract();
    const worker = await T.createWorker('eng', 1, {
      workerPath: '/vendor/worker.min.js', corePath: '/vendor/core/', langPath: '/vendor/lang',
    });
    let text = '';
    for (const f of files) text += (await worker.recognize(f)).data.text + '\n';
    await worker.terminate();
    const names = parseArtists(namesFromOcr(text).join('\n'));
    if (!names.length) return msg($('event-msg'), 'Aucun nom trouvé sur cette image. Essaie une capture plus nette du lineup.', 'error');
    $('event-input').value = names.join('\n');
    msg($('event-msg'), `${names.length} artistes lus. Retire ceux qui sont faux avec ×.`, 'ok');
    await start('Mon événement', names);
  } catch (err) {
    msg($('event-msg'), esc(err.message), 'error');
  }
});

// Older links that carry a lineup: /#t=Title&a=Artist&a=Artist
function importFromHash() {
  if (!location.hash.includes('a=')) return false;
  const p = new URLSearchParams(location.hash.slice(1));
  const names = p.getAll('a').map((s) => s.trim()).filter(Boolean);
  history.replaceState(null, '', location.pathname + location.search);
  if (!names.length) return false;
  start(p.get('t') || 'Mon événement', names);
  return true;
}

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
