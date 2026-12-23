import { scrollPositionFor, visibleRows } from './playlist-scroll'
import { replayGainFactor } from '@shared/replaygain'
import { installGapless, nextUrl } from './gapless'
import Webamp from 'webamp/butterchurn'
import {
  songIdFromUrl,
  type NowPlaying,
  type PlaybackStatus,
  type PlayerCommand
} from '@shared/ipc'
import type { SavedLibraryWindow, SavedWindow } from '@shared/bridge'
import { ScrobbleTracker } from '@shared/scrobble'
import type { Song } from '@shared/subsonic-types'
import { WindowLayout } from './layout'
import { rectToBox, snapBox } from './snap'
import { Store } from './store'
import { songToTrack } from './tracks'

type WebampInstance = InstanceType<typeof Webamp>
const bridge = window.skinamp

export type GenExColors = NonNullable<
  ReturnType<WebampInstance['store']['getState']>['display']['skinGenExColors']
>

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
  play(songs: Song[], startIndex?: number): void
  enqueue(songs: Song[]): void
  /** Play when paused or stopped, pause when playing. */
  playPause(): void
}

/**
 * Adds a gain stage after Webamp's volume control for ReplayGain, so the volume
 * slider and EQ preamp keep their own values. Returns a setter for the factor,
 * or null if this Webamp build has no audio graph we recognise.
 */
function installReplayGain(webamp: WebampInstance): ((factor: number) => void) | null {
  const media = (webamp as unknown as { media?: { _context?: AudioContext; _gainNode?: GainNode } })
    .media
  const context = media?._context
  const volume = media?._gainNode
  if (!context || !volume) return null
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
        if ((action as { type?: string })?.type === 'LOAD_DEFAULT_SKIN')
          void bridge.player.reportDefaultSkin()
        return next(action)
      }
    ]
  })
  const dispatch = webamp.store.dispatch as (a: unknown) => void

  await webamp.renderWhenReady(container)
  webamp.setVolume(init.volume)
  restoreWindows(webamp, init.state.windows)
  if (init.state.queue.length && init.state.index > 0) playIndex(webamp, init.state.index)

  // First run: dock the library to the right of the main window.
  const main = webamp.store.getState().windows.genWindows.main?.position ?? { x: 0, y: 0 }
  const library = new Store<SavedLibraryWindow>(
    init.state.library ?? { ...DEFAULT_LIBRARY, x: main.x + 275, y: main.y }
  )
  const nowPlaying = new Store<NowPlaying>({ song: null, status: 'STOPPED' })
  const genex = new Store<GenExColors | null>(webamp.store.getState().display.skinGenExColors)
  webamp.store.subscribe(() => genex.set(webamp.store.getState().display.skinGenExColors))

  const albumArt = new Store<SavedLibraryWindow>(init.state.albumArt ?? DEFAULT_ALBUM_ART)
  // First open: dock it under the Winamp window stack (measured then, since
  // Webamp's stored positions are not final until the window is fitted).
  let artPlaced = !!init.state.albumArt
  albumArt.subscribe(() => {
    if (artPlaced || !albumArt.get().open) return
    artPlaced = true
    const rects = [...document.querySelectorAll('#webamp .window')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
    const m = document.getElementById('main-window')?.getBoundingClientRect()
    if (!m || !rects.length) return
    const bottom = Math.max(...rects.filter((r) => r.left === m.left).map((r) => r.bottom))
    albumArt.set((w) => ({ ...w, x: Math.round(m.left), y: Math.round(bottom) }))
  })

  // Lyrics opens beside that spot the first time, so the two don't overlap.
  const lyrics = new Store<SavedLibraryWindow>(init.state.lyrics ?? DEFAULT_LYRICS)
  let lyricsPlaced = !!init.state.lyrics
  lyrics.subscribe(() => {
    if (lyricsPlaced || !lyrics.get().open) return
    lyricsPlaced = true
    const rects = [...document.querySelectorAll('#webamp .window')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
    const m = document.getElementById('main-window')?.getBoundingClientRect()
    if (!m || !rects.length) return
    const bottom = Math.max(...rects.filter((r) => r.left === m.left).map((r) => r.bottom))
    lyrics.set((w) => ({ ...w, x: Math.round(m.left + 275), y: Math.round(bottom) }))
  })

  // Window focus, like Winamp: the clicked window is selected and drawn on top.
  const focused = new Store<string | null>(null)
  document.addEventListener(
    'mousedown',
    (e) => {
      const id = (e.target as Element | null)?.closest?.('.sk-window')?.id ?? null
      if (id === null && !(e.target as Element | null)?.closest?.('#webamp .window')) return
      focused.set(id)
      if (id) dispatch({ type: 'SET_FOCUSED_WINDOW', window: null })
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
  const gapless = installGapless((webamp as unknown as { media?: unknown }).media, (leadMs) =>
    bridge.log(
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
    if (position !== null) webamp.store.dispatch({ type: 'SET_PLAYLIST_SCROLL_POSITION', position })
  })
  let replayGainMode = (await bridge.settings.get()).replayGain
  const applyReplayGain = (): void =>
    replayGain?.(replayGainFactor(replayGainMode, nowPlaying.get().song?.replayGain))
  bridge.settings.onChange((s) => {
    replayGainMode = s.replayGain
    applyReplayGain()
  })

  webamp.onTrackDidChange((info) => {
    const status = webamp.getMediaStatus() as PlaybackStatus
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
    const status = (webamp.getMediaStatus() ?? 'STOPPED') as PlaybackStatus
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
        else dispatch({ type: 'LOAD_DEFAULT_SKIN' })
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
 * Webamp snaps a dragged window to its own windows only. Snap it to the Media
 * Library and Album Art as well, with the same rules: after each step of a
 * drag, nudge the window onto any frame edge within reach.
 */
function snapToFrames(webamp: WebampInstance): void {
  const dispatch = webamp.store.dispatch as (a: unknown) => void
  type Positions = Record<string, { x: number; y: number }>
  const positions = (): Positions =>
    Object.fromEntries(
      Object.entries(webamp.store.getState().windows.genWindows).map(([k, w]) => [k, w.position])
    )
  const elementFor = (key: string): Element | null =>
    document.getElementById(`${key}-window`) ??
    (key === 'milkdrop' ? document.querySelector('#webamp .window:not([id])') : null)

  // The main window drags the native window instead, so only the others count.
  let dragged: string | null = null
  document.addEventListener(
    'mousedown',
    (e) => {
      const win = (e.target as Element | null)?.closest?.('#webamp .window')
      if (!win || win.id === 'main-window') dragged = null
      else dragged = win.id ? win.id.replace(/-window$/, '') : 'milkdrop'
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
    const el = elementFor(dragged)
    const frames = [...document.querySelectorAll('.sk-window')]
      .map((f) => rectToBox(f.getBoundingClientRect()))
      .filter((b) => b.width > 0)
    if (!el || !frames.length) return
    const { width, height } = el.getBoundingClientRect()
    const box = { ...next[dragged]!, width, height }
    const snapped = snapBox(box, frames)
    if (snapped.x === box.x && snapped.y === box.y) return
    applying = true
    dispatch({
      type: 'UPDATE_WINDOW_POSITIONS',
      positions: { [dragged]: { x: snapped.x, y: snapped.y } },
      absolute: true
    })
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
    for (const menu of document.querySelectorAll('#webamp-context-menu ul.context-menu')) {
      if (menu.querySelector(':scope > li[data-sk]')) continue
      const milkdrop = [...menu.children].find((li) => li.textContent === 'Milkdrop')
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
  const dispatch = webamp.store.dispatch as (a: unknown) => void
  const positions: Record<string, { x: number; y: number }> = {}
  for (const [id, w] of Object.entries(saved)) positions[id] = { x: w.x, y: w.y }
  dispatch({ type: 'UPDATE_WINDOW_POSITIONS', positions, absolute: true })
  const current = webamp.store.getState().windows.genWindows
  for (const [id, w] of Object.entries(saved)) {
    const live = current[id]
    if (!live) continue
    if (w.size && live.canResize)
      dispatch({ type: 'WINDOW_SIZE_CHANGED', windowId: id, size: w.size })
    if (live.open !== w.open) dispatch({ type: 'TOGGLE_WINDOW', windowId: id })
    if (live.canShade && !!live.shade !== !!w.shade)
      dispatch({ type: 'TOGGLE_WINDOW_SHADE_MODE', windowId: id })
  }
}
