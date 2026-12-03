// "Best songs" of an artist, from Deezer's public API (no key, no login).
// Spotify removed GET /artists/{id}/top-tracks for development-mode apps in
// February 2026, so Deezer's ranking is used for every target platform.

const DEEZER = 'https://api.deezer.com';

const norm = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Deezer HTTP ${res.status}`);
  const data = await res.json();
  if (data && data.error) throw new Error(`Deezer: ${data.error.message || 'error'}`);
  return data;
}

// Pick the best artist among search results: exact (normalized) name match
// with the most fans, else Deezer's first result.
function pickArtist(name, candidates) {
  if (!candidates.length) return null;
  const exact = candidates.filter((a) => norm(a.name) === norm(name));
  if (exact.length) return exact.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0];
  return candidates[0];
}

async function topTracks(name, limit = 5, fetchImpl = fetch) {
  const search = await getJson(fetchImpl, `${DEEZER}/search/artist?q=${encodeURIComponent(name)}&limit=10`);
  const artist = pickArtist(name, search.data || []);
  if (!artist) return { query: name, artist: null, exact: false, tracks: [] };
  const top = await getJson(fetchImpl, `${DEEZER}/artist/${artist.id}/top?limit=${limit}`);
  const list = (top.data || []).slice(0, limit);
  // Deezer's "top" sometimes returns fewer songs than asked. Top up with the
  // artist's most popular songs from search (ordered by Deezer ranking).
  if (list.length < limit) {
    const more = await getJson(fetchImpl, `${DEEZER}/search?q=${encodeURIComponent(`artist:"${artist.name}"`)}&order=RANKING&limit=50`);
    const seen = new Set(list.map((t) => norm(t.title)));
    for (const t of more.data || []) {
      if (list.length >= limit) break;
      if (!t.artist || t.artist.id !== artist.id) continue;
      const key = norm(t.title);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(t);
    }
  }
  return {
    query: name,
    artist: { id: artist.id, name: artist.name, fans: artist.nb_fan, link: artist.link, picture: artist.picture_medium },
    exact: norm(artist.name) === norm(name),
    tracks: list.map((t) => ({
      title: t.title,
      artist: (t.artist && t.artist.name) || artist.name,
      deezerId: t.id,
      deezerLink: t.link,
      preview: t.preview,
      durationSec: t.duration,
    })),
  };
}

module.exports = { topTracks, pickArtist, norm };
