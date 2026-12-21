import Webamp from 'webamp/butterchurn'
import {
  songIdFromUrl,
  type NowPlaying,
  type PlaybackStatus,
  type PlayerCommand
} from '@shared/ipc'
import type { SavedWindow } from '@shared/bridge'
import { ScrobbleTracker } from '@shared/scrobble'
import type { Song } from '@shared/subsonic-types'
import { songToTrack } from './tracks'

type WebampInstance = InstanceType<typeof Webamp>
const bridge = window.skinamp

/** Default arrangement: main, EQ and playlist stacked, Milkdrop to the right. */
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

export async function startPlayer(container: HTMLElement): Promise<void> {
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

  const remember = (songs: Song[]): void => songs.forEach((s) => songsById.set(s.id, s))

  await webamp.renderWhenReady(container)
  webamp.setVolume(init.volume)
  restoreWindows(webamp, init.state.windows)
  if (init.state.queue.length && init.state.index > 0) webamp.setCurrentTrack(init.state.index)

  setupClickThrough()
  setupSkinColors(webamp)

  // Closing Webamp hides the window instead of destroying the player.
  webamp.onWillClose((cancel) => {
    cancel()
    void bridge.player.hide()
  })
  webamp.onMinimize(() => void bridge.player.minimize())

  // ----- now playing + scrobbling -----
  const tracker = new ScrobbleTracker()
  let current: Song | null = null
  let lastStatus: PlaybackStatus = 'STOPPED'

  const report = (): void => {
    const np: NowPlaying = { song: current, status: lastStatus }
    void bridge.player.reportNowPlaying(np)
  }

  webamp.onTrackDidChange((info) => {
    const id = info ? songIdFromUrl(info.url) : null
    current = id ? (songsById.get(id) ?? null) : null
    if (current) tracker.start(current.id, current.duration)
    lastStatus = webamp.getMediaStatus() as PlaybackStatus
    report()
  })

  setInterval(() => {
    const status = (webamp.getMediaStatus() ?? 'STOPPED') as PlaybackStatus
    if (status !== lastStatus) {
      lastStatus = status
      report()
    }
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
      const payload = { queue, index, volume: state.media.volume, windows: snapshotWindows(webamp) }
      const key = JSON.stringify(payload)
      if (key === lastPersisted) return
      lastPersisted = key
      void bridge.player.persist(payload)
    }, 1000)
  }
  webamp.store.subscribe(persist)

  // ----- commands from the library / tray / menu -----
  bridge.player.onCommand((cmd: PlayerCommand) => {
    switch (cmd.type) {
      case 'play':
        if (!cmd.songs.length) return
        remember(cmd.songs)
        webamp.setTracksToPlay(cmd.songs.map(songToTrack))
        if (cmd.startIndex && cmd.startIndex > 0) webamp.setCurrentTrack(cmd.startIndex)
        return
      case 'enqueue':
        remember(cmd.songs)
        webamp.appendTracks(cmd.songs.map(songToTrack))
        return
      case 'setVolume':
        webamp.setVolume(cmd.volume)
        return
      case 'setSkin':
        if (cmd.url) webamp.setSkinFromUrl(cmd.url)
        else webamp.store.dispatch({ type: 'LOAD_DEFAULT_SKIN' })
        return
      case 'transport':
        transport(webamp, cmd.action)
        return
    }
  })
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

/**
 * The window is transparent and covers the screen. Clicks over empty space
 * pass through to the desktop; clicks over Webamp windows are captured.
 */
function setupClickThrough(): void {
  let ignoring = true
  const update = (target: EventTarget | null): void => {
    const el = target as HTMLElement | null
    const overEmpty =
      !el || el === document.documentElement || el === document.body || el.id === 'app'
    if (overEmpty !== ignoring) {
      ignoring = overEmpty
      void bridge.player.setIgnoreMouse(overEmpty)
    }
  }
  window.addEventListener('mousemove', (e) => update(e.target), { passive: true })
  // While a button is held (dragging a Webamp window) never drop the mouse.
  window.addEventListener('mousedown', () => {
    if (ignoring) return
    void bridge.player.setIgnoreMouse(false)
  })
  document.addEventListener('mouseleave', () => update(null))
}

function setupSkinColors(webamp: WebampInstance): void {
  let last = ''
  const check = (): void => {
    const style = webamp.store.getState().display.skinPlaylistStyle
    if (!style) return
    const key = JSON.stringify(style)
    if (key === last) return
    last = key
    void bridge.player.reportSkinColors(style)
  }
  webamp.store.subscribe(check)
  void webamp.skinIsLoaded().then(check)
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
  const maxX = window.innerWidth - 50
  const maxY = window.innerHeight - 20
  const positions: Record<string, { x: number; y: number }> = {}
  for (const [id, w] of Object.entries(saved)) {
    positions[id] = { x: Math.min(Math.max(0, w.x), maxX), y: Math.min(Math.max(0, w.y), maxY) }
  }
  const dispatch = webamp.store.dispatch as (a: unknown) => void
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
