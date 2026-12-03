# Event to playlist

Paste an event link (Shotgun, or any page with schema.org event data), get the
lineup, pick the songs, and create a playlist.

## Run it

```
npm start                            # Node 18+, no dependencies
open http://127.0.0.1:8787
```

Main path is Deezer (no API key needed): the app copies an "Artist - Title"
list and opens Tune My Music's free-text-to-Deezer page, which creates the
playlist in your Deezer account. Spotify and SoundCloud buttons only appear
when their keys are set (`SPOTIFY_CLIENT_ID=xxx npm start`).

Optional SoundCloud: set `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET`
(register the redirect URI `BASE_URL/auth/soundcloud/callback`).
When deployed, set `BASE_URL` to the public https address.

## Spotify setup (5 minutes)
1. Go to https://developer.spotify.com/dashboard and create an app (Web API).
   The app owner needs Spotify Premium.
2. Redirect URI: `http://127.0.0.1:8787/` (Spotify refuses `localhost`; use https once deployed).
3. In "User management", add the Spotify accounts allowed to use it (max 5 in development mode).
4. Copy the Client ID into `SPOTIFY_CLIENT_ID`. No secret is needed (PKCE).

## How it works
- Lineup: `server.js` fetches the page and reads JSON-LD `performer`, then
  `__NEXT_DATA__`, then links to `/artists/<slug>` (Shotgun). You can edit the list.
- Best songs: Deezer's public "top tracks" per artist (no key needed). Spotify
  removed its top-tracks endpoint for development-mode apps in February 2026.
- Spotify: browser login with PKCE, search each song, `POST /me/playlists`,
  `POST /playlists/{id}/items`.
- SoundCloud: server-side OAuth 2.1 + PKCE; API keys need an Artist Pro account.
- Deezer: new API apps are closed (June 2026), so the app copies the song list,
  opens https://www.tunemymusic.com/transfer/freetext-to-deezer (Deezer's own
  recommended transfer tool) and shows the 3 steps. A .txt download is offered too.

## Tests
`npm test` (parser + Deezer matching) and `npm run e2e` (full flow in Chromium,
with the event page, Deezer and Spotify mocked).
