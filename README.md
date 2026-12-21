# Skinamp

A desktop music player for **Navidrome** (and other Subsonic-compatible servers) with full support for **classic Winamp skins (.wsz)**. Runs on macOS and Windows.

The player is [Webamp](https://github.com/captbaritone/webamp) (MIT), a faithful re-implementation of Winamp 2 that renders real skins. Skinamp wraps it in Electron, streams from your Navidrome server, and adds a library browser that takes its colors from the active skin.

## Features

- **Player:** main window, 10-band equalizer, playlist editor, Milkdrop visualizer, shade modes, hotkeys. All from Webamp, all skinnable.
- **Library:** albums (recent, newest, most played, top rated, random, A–Z), artists, genres, search, random mix.
- **Playlists:** create, rename, delete, add/remove tracks (stored on the server).
- **Favorites and ratings:** star songs, albums, and artists; 0–5 star ratings.
- **Scrobbling:** sends now-playing when a track starts and a scrobble after half the track or 4 minutes. Plays made offline are queued and sent later.
- **Offline cache:** download songs, albums, or playlists. Offline mode plays only cached music. The size limit evicts least-recently-played tracks.
- **Skins:** import `.wsz` files (button, drag-and-drop, double-click in Finder/Explorer), switch skins, delete skins. The last skin is remembered.
- **OS integration:** media keys and the system Now Playing controls (Media Session), tray/menu-bar controls, track-change notifications, always-on-top.
- **Remembers state:** queue, current track, volume, and window layout survive restarts.
- **Security:** the password is encrypted with the OS keychain (`safeStorage`). Auth uses Subsonic salted tokens; the password is never sent in plain text.

## Develop

```bash
npm install
npm run dev
```

No server handy? Start the mock server (user `dev`, password `dev`) and log in with `http://127.0.0.1:4533`:

```bash
node scripts/mock-navidrome.mjs
```

Quality gate: `npm run check` (typecheck, lint, unit tests).

## Build installers

```bash
npm run build:mac   # dist/Skinamp-<version>-mac.dmg (universal: Apple silicon + Intel)
npm run build:win   # dist/Skinamp-<version>-win-setup.exe (x64 + arm64)
```

Signing: electron-builder uses any signing identity it finds in your keychain. To notarize on macOS, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`, then set `mac.notarize: true` in `electron-builder.yml`. For Windows, set `CSC_LINK` / `CSC_KEY_PASSWORD`.

## How it works

```
main process
  subsonic/client.ts   Subsonic API client (token auth)
  protocol.ts          navi://stream|cover|skin: serves cached files or proxies Navidrome,
                       forwarding Range headers so seeking works and WebAudio gets CORS headers
  cache/               offline downloads (LRU) + offline scrobble queue
  index.ts             IPC, windows, tray, menus, notifications
player window          transparent overlay hosting Webamp; empty areas pass clicks through
library window         React UI; sends Play / Queue commands to the player over IPC
```

## Known limits

- Modern Winamp 3/5 skins (`.wal`) are not supported. Classic `.wsz` only.
- The player window covers the primary display only.
- Skins picked from Webamp's own "Load Skin…" file option are not remembered. Import them in the Skins page instead.
