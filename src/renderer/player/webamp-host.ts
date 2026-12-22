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
  genex: Store<GenExColors | null>
  play(songs: Song[], startIndex?: number): void
  enqueue(songs: Song[]): void
  /** Mark the Media Library as the focused window (deselects Webamp's windows). */
  focusLibrary(): void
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

  const layout = new WindowLayout(webamp, library)
  addLibraryMenuItem(library)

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

  webamp.onTrackDidChange((info) => {
    const id = info ? songIdFromUrl(info.url) : null
    const song = id ? (songsById.get(id) ?? null) : null
    if (song) tracker.start(song.id, song.duration)
    report({ song, status: webamp.getMediaStatus() as PlaybackStatus })
  })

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
        library: library.get()
      }
      const key = JSON.stringify(payload)
      if (key === lastPersisted) return
      lastPersisted = key
      void bridge.player.persist(payload)
    }, 1000)
  }
  webamp.store.subscribe(persist)
  library.subscribe(persist)

  const controller: PlayerController = {
    webamp,
    layout,
    nowPlaying,
    library,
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
    focusLibrary() {
      dispatch({ type: 'SET_FOCUSED_WINDOW', window: null })
    }
  }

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
 * Winamp lists the Media Library with the other windows in its main menu.
 * Webamp's menu has no extension point, so add the item when the menu opens.
 */
function addLibraryMenuItem(library: Store<SavedLibraryWindow>): void {
  new MutationObserver(() => {
    for (const menu of document.querySelectorAll('#webamp-context-menu ul.context-menu')) {
      if (menu.querySelector(':scope > li[data-ml]')) continue
      const milkdrop = [...menu.children].find((li) => li.textContent === 'Milkdrop')
      if (!milkdrop) continue
      const item = document.createElement('li')
      item.dataset.ml = ''
      item.textContent = 'Media Library'
      if (library.get().open) item.classList.add('checked')
      item.addEventListener('click', () => library.set((l) => ({ ...l, open: !l.open })))
      milkdrop.after(item)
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
