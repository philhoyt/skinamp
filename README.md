# Skinamp

A desktop music player for **Navidrome** (and other Subsonic-compatible servers) with full support for **classic Winamp skins (.wsz)**. Runs on macOS and Windows.

The player is [Webamp](https://github.com/captbaritone/webamp) (MIT), a faithful re-implementation of Winamp 2 that renders real skins. Skinamp wraps it in Electron, streams from your Navidrome server, and adds a Winamp-style **Media Library** window drawn with the active skin.

## Features

- **Player:** main window, 10-band equalizer, playlist editor, Milkdrop visualizer, shade modes, hotkeys. All from Webamp, all skinnable.
- **Media Library** (Cmd/Ctrl+L): a Winamp 5-style window using the skin's frame and colors. Tree on the left; Artist / Album panes over a sortable track list; recently added, recently played, most played, top rated, genres, favorites, random mix, search. Double-click plays; right-click for enqueue, playlists, favorites, ratings, and downloads.
- **Playlists:** create, rename, delete, add/remove tracks (stored on the server).
- **Favorites and ratings:** star songs, albums, and artists; 0–5 star ratings.
- **Scrobbling:** sends now-playing when a track starts and a scrobble after half the track or 4 minutes. Plays made offline are queued and sent later.
- **Offline cache:** download songs, albums, or playlists. Offline mode plays only cached music. The size limit evicts least-recently-played tracks.
- **Skins:** import `.wsz` files (Media Library › Skins, drag-and-drop, double-click in Finder/Explorer), switch skins, delete skins. The last skin is remembered.
- **Real Winamp windows:** the app window is exactly the size of the Winamp windows. Drag the main window to move the whole player (across displays too); drag the EQ, playlist, or library to rearrange them. Windows snap and dock like Winamp.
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
windows.ts             one frameless, transparent window sized to the Winamp windows
renderer/player
  webamp-host.ts       Webamp lifecycle, queue, scrobbling, persistence
  layout.ts            keeps the native window fitted to the Winamp windows; grows it to the
                       screen while a single window is dragged, resized, or a menu is open
  library/             the Media Library (React), mounted inside Webamp so skin CSS applies
```

## Known limits

- Modern Winamp 3/5 skins (`.wal`) are not supported. Classic `.wsz` only.
- While you drag the EQ, playlist, or library, the app window briefly covers the current display.
- Skins picked from Webamp's own "Load Skin…" file option are not remembered. Import them in Media Library › Skins instead.

## Display size and Album Art

- **View → 1× / 1.5× / 2× Size** (Cmd/Ctrl `+`, `-`, `0`) or Preferences → Display scales the Winamp windows (main, equalizer, playlist, Milkdrop). The Media Library and Album Art stay at normal size.
- **Album Art**: open it from Winamp's main menu (next to Media Library). It shows the current track's cover, stays at normal size like the library, and snaps to the other windows.
- **Space** plays or pauses from any window: player, playlist, EQ, library or Album Art.
