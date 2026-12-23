# Skinamp

Skinamp plays your Navidrome library in Winamp. Load a classic `.wsz` skin and the main window, equalizer, playlist, Media Library and Album Art window all wear it. Skinamp runs on macOS and Windows.

![Skinamp: the Winamp main window, equalizer and playlist next to the Media Library](docs/screenshot.png)

Skinamp runs [Webamp](https://github.com/captbaritone/webamp), Jordan Eldredge's MIT-licensed recreation of Winamp 2, inside Electron. It streams from Navidrome or any other Subsonic-compatible server.

## Install

Download the installer for your system from the [latest release](https://github.com/philhoyt/skinamp/releases/latest):

| System                         | File                              |
| ------------------------------ | --------------------------------- |
| macOS, Apple silicon and Intel | `Skinamp-<version>-mac.dmg`       |
| Windows, x64 and Arm           | `Skinamp-<version>-win-setup.exe` |

I haven't notarized the macOS build or signed the Windows build, so your system warns you on first launch:

- **macOS:** open Skinamp once, then go to System Settings › Privacy & Security and click **Open Anyway**.
- **Windows:** SmartScreen shows "Windows protected your PC". Click **More info**, then **Run anyway**.

Log in with your server address, username and password. Skinamp encrypts the password with your system keychain and signs requests with Subsonic salted tokens, so the password never travels in plain text.

## Features

- **Media Library:** open it from Winamp's main menu or with Cmd/Ctrl+L. Browse artists and albums, recently added, recently played, most played, top rated, genres, favorites, random mixes and your playlists. Type in the search box to filter artists; press Enter to search your whole library. Double-click to play, or right-click to enqueue, add to a playlist, star, rate or download.
- **Album Art:** open it from Winamp's main menu. It shows the current track's cover and keeps the picture square as you resize it.
- **Skins:** browse classic skins at the [Winamp Skin Museum](https://skins.webamp.org/) and download the `.wsz` file of any you like. Import it in Media Library › Skins, by dropping it on the player, or by double-clicking it in Finder or Explorer. Skinamp reopens with your last skin.
- **Window layout:** windows snap and dock to each other and to the screen edges. Drag the main window to move the whole player. Skinamp restores your layout, queue, volume and current track on launch.
- **Size:** pick View › 1×, 1.5× or 2× Size, or press Cmd/Ctrl `+` and `-`. The setting enlarges the Winamp windows and leaves the library and Album Art at normal size.
- **Keyboard:** Space plays and pauses from any window. In the library, the arrow keys move through the tree, panes and track list, Enter plays, Shift+Enter enqueues, and typing jumps to the first matching row.
- **Scrobbling:** Skinamp reports a track as now playing when it starts and scrobbles it after half its length or four minutes, whichever comes first.
- **Offline:** download songs, albums or playlists, then turn on offline mode in Preferences. Skinamp queues scrobbles while you're offline and sends them when you reconnect. You set a cache limit, and Skinamp deletes the least recently played tracks to stay under it.
- **System controls:** media keys, the macOS Now Playing panel, a tray or menu bar icon, and track-change notifications.

## Limits

- Skinamp loads classic `.wsz` skins. Modern Winamp 3 and 5 skins (`.wal`) won't load.
- The size setting enlarges Milkdrop too, because Webamp draws Milkdrop as one of its own windows.
- While you drag the equalizer, playlist or library, the app window covers the display until you let go.
- Skins you open with Webamp's own "Load Skin…" option disappear on restart. Import them in Media Library › Skins instead.

## Develop

You need Node 26.

```bash
npm install
npm run dev
```

The repo includes a mock Subsonic server with two artists, two albums and a playlist. Start it, then log in at `http://127.0.0.1:4533` as `dev` with password `dev`:

```bash
node scripts/mock-navidrome.mjs
```

`npm run check` runs the typecheck, lint and unit tests. `npm run test:e2e` builds the app and drives it against the mock server: it logs in, plays an album, skips a track, and checks that gapless playback and ReplayGain attached to Webamp. A Skinamp window opens for a few seconds, muted, with a temporary profile. GitHub Actions runs both on each push and pull request.

To build installers on your machine:

```bash
npm run build:mac   # universal DMG in dist/
npm run build:win   # x64 + Arm installer in dist/; you can build it on macOS
```

## Releases

Tag a version and push it. GitHub Actions builds both installers and publishes them as a release:

```bash
npm version 0.2.0
git push --follow-tags
```

The workflow stops if the tag doesn't match the version in `package.json`.

The workflow signs builds when you add these repository secrets. Without them you get an unsigned Windows installer and an ad-hoc signed Mac app.

| Secrets                                                    | Use                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`                     | Developer ID Application certificate as a base64 `.p12`, and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarization. Needs the Mac certificate.                                  |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | Windows code signing certificate and its password                         |

## How it fits together

```
src/main/
  subsonic/client.ts   Subsonic API client with token auth and a 15 s request timeout
  protocol.ts          navi:// scheme: serves cached files or proxies Navidrome, forwarding
                       Range headers so seeking works and WebAudio gets CORS headers
  cache/               offline downloads (LRU) and the offline scrobble queue
  windows.ts           one frameless, transparent window that hugs the Winamp windows
  index.ts             IPC, tray, menus, notifications
src/renderer/player/
  webamp-host.ts       Webamp lifecycle, queue, scrobbling, persistence
  webamp-internals.ts  everything used that Webamp does not document: private audio fields,
                       Redux action names, DOM ids. Re-check this file when upgrading Webamp
  layout.ts            resizes the native window to fit the Winamp windows, and grows it to
                       the display while you drag a window or open a menu
  library/             Media Library and Album Art (React), mounted inside Webamp so the
                       skin's CSS reaches them
```

## License

MIT. See [LICENSE](LICENSE). Webamp carries its own MIT license. Skins belong to their authors.
