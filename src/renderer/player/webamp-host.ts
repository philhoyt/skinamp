import { scrollPositionFor, visibleRows } from './playlist-scroll'
import { replayGainFactor } from '@shared/replaygain'
import { installGapless, nextUrl } from './gapless'
import Webamp from 'webamp/butterchurn'
import { songIdFromUrl, type NowPlaying, type PlayerCommand } from '@shared/ipc'
import type { SavedLibraryWindow, SavedWindow } from '@shared/bridge'
import { ScrobbleTracker } from '@shared/scrobble'
import type { Song } from '@shared/subsonic-types'
import { WindowLayout } from './layout'
import { rectToBox, snapBox } from './snap'
import { Store } from './store'
import { songToTrack } from './tracks'
import { installTrackMenu, type TrackMenu } from './track-menu'
import {
  elementSource,
  LOAD_DEFAULT_SKIN,
  MAIN_WINDOW_ID,
  MENU_LIST_SELECTOR,
  MILKDROP_MENU_LABEL,
  volumeNode,
  webampActions,
  WINDOW_SELECTOR,
  windowElement,
  windowKey,
  type WebampInstance,
  type WindowPositions
} from './webamp-internals'

/** Width of the main window; the first-run layout docks other windows beside it. */
const MAIN_WINDOW_WIDTH = 275
const bridge = window.skinamp

export type GenExColors = NonNullable<
  ReturnType<WebampInstance['store']['getState']>['display']['skinGenExColors']
>

/** Webamp's own color for the playing track when a skin has no pledit.txt, as in its default skin. */
const DEFAULT_PLAYING_COLOR = '#FFFFFF'

function playlistCurrentColor(webamp: WebampInstance): string {
  return webamp.store.getState().display.skinPlaylistStyle?.current ?? DEFAULT_PLAYING_COLOR
}

/** Default arrangement: main, EQ and playlist stacked; Milkdrop starts closed. */
const DEFAULT_LAYOUT = {
  main: { position: { top: 0, left: 0 } },
  equalizer: { position: { top: 116, left: 0 } },
  playlist: { position: { top: 232, left: 0 }, size: { extraHeight: 4, extraWidth: 0 } },
  milkdrop: {
    position: { top: 0, left: 275 },
    size: { extraHeight: 12, extraWidth: 7 },
    closed: true
  }
}

/** 256x256 art inside the gen frame (11 + 8 px sides, 20 + 14 px top and bottom). */
export const DEFAULT_ALBUM_ART: SavedLibraryWindow = {
  x: 275,
  y: 348,
  width: 275,
  height: 290,
  open: false
}

export const DEFAULT_LYRICS: SavedLibraryWindow = {
  x: 550,
  y: 348,
  width: 275,
  height: 290,
  open: false
}

export const DEFAULT_LIBRARY: SavedLibraryWindow = {
  x: 275,
  y: 0,
  width: 550,
  height: 348,
  open: true
}

export interface PlayerController {
  webamp: WebampInstance
  layout: WindowLayout
  nowPlaying: Store<NowPlaying>
  library: Store<SavedLibraryWindow>
  albumArt: Store<SavedLibraryWindow>
  lyrics: Store<SavedLibraryWindow>
  /** Playback position in seconds. */
  position(): number
  seek(seconds: number): void
  /** DOM id of the focused library-side window (Media Library, Album Art), or null. */
  focused: Store<string | null>
  genex: Store<GenExColors | null>
  /** The skin's color for the playing track in the playlist (pledit.txt "Current"). */
  playingColor: Store<string>
  play(songs: Song[], startIndex?: number): void
  enqueue(songs: Song[]): void
  /** Play when paused or stopped, pause when playing. */
  playPause(): void
  /** The track actions Webamp's right-click menu offers; the library side fills them in. */
  trackMenu: TrackMenu
  /** Shows a short message in the main window's song display. */
  showMessage(text: string): void
}

/** How long a message stays in the song display, like the library's status line. */
const MESSAGE_MS = 3000

/**
 * Adds a gain stage after Webamp's volume control for ReplayGain, so the volume
 * slider and EQ preamp keep their own values. Returns a setter for the factor,
 * or null if this Webamp build has no audio graph we recognise.
 */
function installReplayGain(webamp: WebampInstance): ((factor: number) => void) | null {
  const node = volumeNode(webamp)
  if (!node) return null
  const { context, volume } = node
  const stage = context.createGain()
  volume.disconnect()
  volume.connect(stage)
  stage.connect(context.destination)
  let current = 1
  return (factor) => {
    if (factor === current) return
    current = factor
    // A short ramp avoids a click when the factor changes between tracks.
    stage.gain.setTargetAtTime(factor, context.currentTime, 0.02)
    void bridge.log('player', `replay gain x${factor.toFixed(2)}`)
  }
}

export async function startPlayer(container: HTMLElement): Promise<PlayerController> {
  const init = await bridge.player.init()
  const songsById = new Map<string, Song>()
  for (const s of init.state.queue) songsById.set(s.id, s)

  const webamp: WebampInstance = new Webamp({
    initialSkin: init.skin.url ? { url: init.skin.url } : undefined,
    availableSkins: init.availableSkins
      .filter((s) => s.url)
      .map(({ url, name }) => ({ url, name })),
    initialTracks: init.state.queue.map(songToTrack),
    windowLayout: DEFAULT_LAYOUT,
    enableHotkeys: true,
    enableMediaSession: true,
    zIndex: 10,
    __customMiddlewares: [
      () => (next: (a: unknown) => unknown) => (action: unknown) => {
        if ((action as { type?: string })?.type === LOAD_DEFAULT_SKIN)
          void bridge.player.reportDefaultSkin()
        return next(action)
      }
    ]
  })
  const actions = webampActions(webamp)

  await webamp.renderWhenReady(container)
  webamp.setVolume(init.volume)
  restoreWindows(webamp, init.state.windows)
  if (init.state.queue.length && init.state.index > 0) playIndex(webamp, init.state.index)

  // First run: dock the library to the right of the main window.
  const main = webamp.store.getState().windows.genWindows.main?.position ?? { x: 0, y: 0 }
  const library = new Store<SavedLibraryWindow>(
    init.state.library ?? { ...DEFAULT_LIBRARY, x: main.x + MAIN_WINDOW_WIDTH, y: main.y }
  )
  const nowPlaying = new Store<NowPlaying>({ song: null, status: 'STOPPED' })
  const genex = new Store<GenExColors | null>(webamp.store.getState().display.skinGenExColors)
  const playingColor = new Store(playlistCurrentColor(webamp))
  webamp.store.subscribe(() => {
    genex.set(webamp.store.getState().display.skinGenExColors)
    playingColor.set(playlistCurrentColor(webamp))
  })

  const albumArt = new Store<SavedLibraryWindow>(init.state.albumArt ?? DEFAULT_ALBUM_ART)
  // First open: dock it under the Winamp window stack.
  if (!init.state.albumArt) placeOnFirstOpen(albumArt, 0)

  // Lyrics opens beside that spot the first time, so the two don't overlap.
  const lyrics = new Store<SavedLibraryWindow>(init.state.lyrics ?? DEFAULT_LYRICS)
  if (!init.state.lyrics) placeOnFirstOpen(lyrics, MAIN_WINDOW_WIDTH)

  // Window focus, like Winamp: the clicked window is selected and drawn on top.
  const focused = new Store<string | null>(null)
  document.addEventListener(
    'mousedown',
    (e) => {
      const id = (e.target as Element | null)?.closest?.('.sk-window')?.id ?? null
      if (id === null && !(e.target as Element | null)?.closest?.(WINDOW_SELECTOR)) return
      focused.set(id)
      if (id) actions.clearFocus()
    },
    true
  )

  const layout = new WindowLayout(webamp, [library, albumArt, lyrics])
  snapToFrames(webamp)
  addWindowMenuItems([
    { label: 'Media Library', store: library },
    { label: 'Album Art', store: albumArt },
    { label: 'Lyrics', store: lyrics }
  ])

  // Closing Webamp hides the window instead of destroying the player.
  webamp.onWillClose((cancel) => {
    cancel()
    void bridge.player.hide()
  })
  webamp.onMinimize(() => void bridge.player.minimize())

  // ----- now playing + scrobbling -----
  const tracker = new ScrobbleTracker()
  const report = (patch: Partial<NowPlaying>): void => {
    nowPlaying.set((np) => ({ ...np, ...patch }))
    void bridge.player.reportNowPlaying(nowPlaying.get())
  }

  const replayGain = installReplayGain(webamp)
  if (!replayGain)
    void bridge.log('player', 'replay gain unavailable: unexpected Webamp audio graph')

  // Gapless: keep the engine told which track follows the current one.
  const gapless = installGapless(
    elementSource(webamp),
    (leadMs) =>
      void bridge.log(
        'player',
        `gapless hand-over: next track was started ${Math.round(leadMs)} ms before Webamp asked for it`
      )
  )
  if (gapless) {
    const tellNext = (): void => {
      const state = webamp.store.getState()
      gapless.setNext(
        nextUrl({
          trackOrder: state.playlist.trackOrder,
          currentTrack: state.playlist.currentTrack,
          shuffle: state.media.shuffle,
          repeat: state.media.repeat,
          urlOf: (id) => state.tracks[id]?.url
        })
      )
    }
    tellNext()
    webamp.store.subscribe(tellNext)
  } else void bridge.log('player', 'gapless unavailable: unexpected Webamp audio source')
  // Keep the playing track in view; shuffle would otherwise play rows the
  // playlist is not showing.
  let followed: number | null = null
  webamp.store.subscribe(() => {
    const state = webamp.store.getState()
    const current = state.playlist.currentTrack
    if (current === followed) return
    followed = current
    if (current === null) return
    const position = scrollPositionFor(
      state.playlist.trackOrder.indexOf(current),
      state.playlist.trackOrder.length,
      visibleRows(state.windows.genWindows.playlist?.size?.[1] ?? 0),
      state.display.playlistScrollPosition
    )
    if (position !== null) actions.scrollPlaylist(position)
  })
  let replayGainMode = (await bridge.settings.get()).replayGain
  const applyReplayGain = (): void =>
    replayGain?.(replayGainFactor(replayGainMode, nowPlaying.get().song?.replayGain))
  bridge.settings.onChange((s) => {
    replayGainMode = s.replayGain
    applyReplayGain()
  })

  webamp.onTrackDidChange((info) => {
    const status = webamp.getMediaStatus()
    // Webamp reports "no track" whenever playback isn't running. A paused or
    // stopped track is still the current one: keep it for Lyrics and Album Art.
    if (!info && webamp.store.getState().playlist.currentTrack !== null) {
      report({ status })
      return
    }
    const id = info ? songIdFromUrl(info.url) : null
    const song = id ? (songsById.get(id) ?? null) : null
    const before = nowPlaying.get()
    const resumed = before.status === 'PAUSED' && !!song && before.song?.id === song.id
    replayGain?.(replayGainFactor(replayGainMode, song?.replayGain))
    // Resuming a paused track must not restart its scrobble timer.
    if (song && !resumed) tracker.start(song.id, song.duration)
    report({ song, status })
  })

  // A restored queue loads its track without a track-change event; show it anyway.
  const restored = init.state.queue[init.state.index]
  if (restored) nowPlaying.set((np) => ({ ...np, song: restored }))
  applyReplayGain()

  setInterval(() => {
    const status = webamp.getMediaStatus() ?? 'STOPPED'
    if (status !== nowPlaying.get().status) report({ status })
    if (status === 'PLAYING') {
      const done = tracker.tick(1)
      if (done) void bridge.player.scrobble(done, tracker.startedAt)
    }
  }, 1000)

  // ----- persistence -----
  // Webamp updates its store several times a second while playing, so this
  // throttles (not debounces) and only sends when something actually changed.
  let persistTimer: number | undefined
  let lastPersisted = ''
  const persist = (): void => {
    if (persistTimer !== undefined) return
    persistTimer = window.setTimeout(() => {
      persistTimer = undefined
      const state = webamp.store.getState()
      const tracks = webamp.getPlaylistTracks()
      const queue = tracks
        .map((t) => songsById.get(songIdFromUrl(t.url) ?? ''))
        .filter((s): s is Song => !!s)
      const index = Math.max(
        0,
        tracks.findIndex((t) => t.id === state.playlist.currentTrack)
      )
      const payload = {
        queue,
        index,
        volume: state.media.volume,
        windows: snapshotWindows(webamp),
        library: library.get(),
        albumArt: albumArt.get(),
        lyrics: lyrics.get()
      }
      const key = JSON.stringify(payload)
      if (key === lastPersisted) return
      lastPersisted = key
      void bridge.player.persist(payload)
    }, 1000)
  }
  webamp.store.subscribe(persist)
  library.subscribe(persist)
  albumArt.subscribe(persist)
  lyrics.subscribe(persist)

  const trackMenu: TrackMenu = { items: null }
  installTrackMenu(
    webamp,
    (trackId) => {
      const url = webamp.store.getState().tracks[trackId]?.url
      return songsById.get((url && songIdFromUrl(url)) ?? '')
    },
    trackMenu
  )
  let messageTimer: number | undefined

  const controller: PlayerController = {
    webamp,
    layout,
    nowPlaying,
    library,
    albumArt,
    lyrics,
    position: () => webamp.store.getState().media.timeElapsed ?? 0,
    seek: (seconds) => webamp.seekToTime(seconds),
    focused,
    genex,
    playingColor,
    play(songs, startIndex = 0) {
      if (!songs.length) return
      songs.forEach((s) => songsById.set(s.id, s))
      webamp.setTracksToPlay(songs.map(songToTrack))
      if (startIndex > 0) playIndex(webamp, startIndex)
    },
    enqueue(songs) {
      songs.forEach((s) => songsById.set(s.id, s))
      webamp.appendTracks(songs.map(songToTrack))
    },
    playPause() {
      transport(webamp, 'playPause')
    },
    trackMenu,
    showMessage(text) {
      actions.setMessage(text)
      window.clearTimeout(messageTimer)
      messageTimer = window.setTimeout(() => actions.setMessage(null), MESSAGE_MS)
    }
  }

  // Space plays or pauses from any Winamp window, as it does in the library.
  // Webamp has no Space hotkey (classic Winamp uses X and C). Keys typed in the
  // library never get here: it stops them at #ml-host and handles Space itself.
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    const t = e.target
    if (
      t instanceof HTMLElement &&
      (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(t.tagName))
    ) {
      return
    }
    e.preventDefault()
    controller.playPause()
  })

  // ----- commands from the tray / app menu -----
  bridge.player.onCommand((cmd: PlayerCommand) => {
    switch (cmd.type) {
      case 'play':
        controller.play(cmd.songs, cmd.startIndex)
        return
      case 'enqueue':
        controller.enqueue(cmd.songs)
        return
      case 'setVolume':
        webamp.setVolume(cmd.volume)
        return
      case 'setSkin':
        if (cmd.url) webamp.setSkinFromUrl(cmd.url)
        else actions.loadDefaultSkin()
        return
      case 'library':
        library.set((l) => ({ ...l, open: cmd.open ?? !l.open }))
        return
      case 'transport':
        transport(webamp, cmd.action)
        return
    }
  })

  return controller
}

/**
 * The first time one of our windows opens, docks it under the stack of Winamp
 * windows that share the main window's left edge, `dx` pixels to the right.
 * Measured at that moment: Webamp's stored positions are not final until the
 * native window has been fitted.
 */
function placeOnFirstOpen(store: Store<SavedLibraryWindow>, dx: number): void {
  let placed = false
  store.subscribe(() => {
    if (placed || !store.get().open) return
    placed = true
    const rects = [...document.querySelectorAll(WINDOW_SELECTOR)]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
    const m = document.getElementById(MAIN_WINDOW_ID)?.getBoundingClientRect()
    if (!m || !rects.length) return
    const bottom = Math.max(...rects.filter((r) => r.left === m.left).map((r) => r.bottom))
    store.set((w) => ({ ...w, x: Math.round(m.left + dx), y: Math.round(bottom) }))
  })
}

/**
 * Webamp snaps a dragged window to its own windows only. Snap it to the Media
 * Library and Album Art as well, with the same rules: after each step of a
 * drag, nudge the window onto any frame edge within reach.
 */
function snapToFrames(webamp: WebampInstance): void {
  const actions = webampActions(webamp)
  const positions = (): WindowPositions =>
    Object.fromEntries(
      Object.entries(webamp.store.getState().windows.genWindows).map(([k, w]) => [k, w.position])
    )

  // The main window drags the native window instead, so only the others count.
  let dragged: string | null = null
  document.addEventListener(
    'mousedown',
    (e) => {
      const win = (e.target as Element | null)?.closest?.(WINDOW_SELECTOR)
      dragged = !win || win.id === MAIN_WINDOW_ID ? null : windowKey(win)
    },
    true
  )
  window.addEventListener('mouseup', () => (dragged = null), true)

  let prev = positions()
  let applying = false
  webamp.store.subscribe(() => {
    if (applying) return
    const before = prev
    const next = (prev = positions())
    if (!dragged) return
    // Exactly the dragged window moved: a drag step (re-fitting shifts them all).
    const moved = Object.keys(next).filter(
      (k) => before[k] && (before[k].x !== next[k]!.x || before[k].y !== next[k]!.y)
    )
    if (moved.length !== 1 || moved[0] !== dragged) return
    const el = windowElement(dragged)
    const frames = [...document.querySelectorAll('.sk-window')]
      .map((f) => rectToBox(f.getBoundingClientRect()))
      .filter((b) => b.width > 0)
    if (!el || !frames.length) return
    const { width, height } = el.getBoundingClientRect()
    const box = { ...next[dragged]!, width, height }
    const snapped = snapBox(box, frames)
    if (snapped.x === box.x && snapped.y === box.y) return
    applying = true
    actions.moveWindows({ [dragged]: { x: snapped.x, y: snapped.y } })
    applying = false
    prev = positions()
  })
}

/**
 * Winamp lists its extra windows with the others in its main menu. Webamp's
 * menu has no extension point, so add the items when the menu opens.
 */
function addWindowMenuItems(items: { label: string; store: Store<SavedLibraryWindow> }[]): void {
  new MutationObserver(() => {
    for (const menu of document.querySelectorAll(MENU_LIST_SELECTOR)) {
      if (menu.querySelector(':scope > li[data-sk]')) continue
      const milkdrop = [...menu.children].find((li) => li.textContent === MILKDROP_MENU_LABEL)
      if (!milkdrop) continue
      let after: Element = milkdrop
      for (const { label, store } of items) {
        const li = document.createElement('li')
        li.dataset.sk = ''
        li.textContent = label
        if (store.get().open) li.classList.add('checked')
        li.addEventListener('click', () => store.set((w) => ({ ...w, open: !w.open })))
        after.after(li)
        after = li
      }
    }
  }).observe(document.body, { childList: true, subtree: true })
}

/**
 * Webamp's setCurrentTrack() passes its argument to playTrack(), which expects a
 * track id rather than a playlist index, so translate here.
 */
function playIndex(webamp: WebampInstance, index: number): void {
  const id = webamp.store.getState().playlist.trackOrder[index]
  if (id !== undefined) webamp.setCurrentTrack(id)
}

function transport(webamp: WebampInstance, action: string): void {
  switch (action) {
    case 'playPause':
      if (webamp.getMediaStatus() === 'PLAYING') webamp.pause()
      else webamp.play()
      break
    case 'play':
      webamp.play()
      break
    case 'pause':
      webamp.pause()
      break
    case 'next':
      webamp.nextTrack()
      break
    case 'previous':
      webamp.previousTrack()
      break
    case 'stop':
      webamp.stop()
      break
  }
}

function snapshotWindows(webamp: WebampInstance): Record<string, SavedWindow> {
  const { genWindows } = webamp.store.getState().windows
  const out: Record<string, SavedWindow> = {}
  for (const [id, w] of Object.entries(genWindows)) {
    out[id] = {
      x: w.position.x,
      y: w.position.y,
      open: w.open,
      shade: w.shade,
      size: w.canResize ? w.size : undefined
    }
  }
  return out
}

function restoreWindows(
  webamp: WebampInstance,
  saved: Record<string, SavedWindow> | undefined
): void {
  if (!saved) return
  const actions = webampActions(webamp)
  const positions: WindowPositions = {}
  for (const [id, w] of Object.entries(saved)) positions[id] = { x: w.x, y: w.y }
  actions.moveWindows(positions)
  const current = webamp.store.getState().windows.genWindows
  for (const [id, w] of Object.entries(saved)) {
    const live = current[id]
    if (!live) continue
    if (w.size && live.canResize) actions.resizeWindow(id, w.size)
    if (live.open !== w.open) actions.toggleWindow(id)
    if (live.canShade && !!live.shade !== !!w.shade) actions.toggleShade(id)
  }
}
