import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  type Rectangle,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import {
  API_METHODS,
  DEFAULT_SETTINGS,
  MAX_BITRATES,
  REPLAY_GAIN_MODES,
  type ApiMethod,
  type LoginRequest,
  type NowPlaying,
  type PlayerCommand,
  type SessionInfo,
  type Settings,
  UI_SCALES
} from '@shared/ipc'
import type { PersistedPlayerState, PlayerInit } from '@shared/bridge'
import type { Song } from '@shared/subsonic-types'
import { DownloadManager } from './cache/downloads'
import { ScrobbleQueue } from './cache/scrobble-queue'
import { CredentialStore } from './credentials'
import { JsonStore, setStoreReporter } from './json-store'
import { errorText, log, logPath } from './log'
import { handleNaviProtocol, registerNaviScheme } from './protocol'
import { SkinLibrary } from './skins'
import { SubsonicClient, normalizeServerUrl } from './subsonic/client'
import { AppTray } from './tray'
import { PlayerWindow } from './windows'

type PlayerState = PersistedPlayerState

registerNaviScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

// Before any store is made: an unreadable settings file must leave a trace.
setStoreReporter((message) => log('store', message))

const userData = app.getPath('userData')
const settings = new JsonStore<Settings>(join(userData, 'settings.json'), DEFAULT_SETTINGS)
const playerState = new JsonStore<PlayerState>(join(userData, 'player-state.json'), {
  queue: [],
  index: 0
})
const credentials = new CredentialStore(join(userData, 'session.json'))
const skins = new SkinLibrary(join(userData, 'skins'))
const scrobbles = new ScrobbleQueue(join(userData, 'scrobble-queue.json'))

let client: SubsonicClient | null = null
let downloads: DownloadManager
let player: PlayerWindow | null = null
let tray: AppTray | null = null
let quitting = false
let nowPlaying: NowPlaying = { song: null, status: 'STOPPED' }
const pendingSkinFiles: string[] = []

// ---------- helpers ----------

/** Electron's fetch (system proxy and certificates), in the shape SubsonicClient takes. */
const netFetch = net.fetch.bind(net) as typeof fetch

function broadcast(channel: string, ...args: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

function session(): SessionInfo {
  const last = credentials.lastServer()
  return { loggedIn: !!client, serverUrl: last.serverUrl, username: last.username }
}

function playerWindow(): BrowserWindow {
  if (!player || player.win.isDestroyed()) player = openPlayer()
  return player.win
}

function sendToPlayer(cmd: PlayerCommand): void {
  const win = playerWindow()
  if (!win.isVisible()) win.show()
  win.webContents.send('player:command', cmd)
}

/** Opens (or with no argument toggles) the Media Library window inside the player. */
function showLibrary(open?: boolean): void {
  sendToPlayer({ type: 'library', open })
  playerWindow().focus()
}

function openPlayer(): PlayerWindow {
  const p = new PlayerWindow({
    alwaysOnTop: settings.get().alwaysOnTop,
    scale: settings.get().uiScale,
    position: settings.get().playerPosition,
    onMoved: (pos) => settings.set({ playerPosition: pos })
  })
  p.win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      p.win.hide()
    }
  })
  return p
}

function togglePlayer(): void {
  const win = playerWindow()
  if (win.isVisible()) win.hide()
  else win.show()
}

function applySettings(patch: Partial<Settings>): Settings {
  if (patch.uiScale !== undefined && !(UI_SCALES as readonly number[]).includes(patch.uiScale)) {
    delete patch.uiScale
  }
  if (patch.replayGain !== undefined && !REPLAY_GAIN_MODES.includes(patch.replayGain)) {
    delete patch.replayGain
  }
  if (
    patch.maxBitrate !== undefined &&
    !(MAX_BITRATES as readonly number[]).includes(patch.maxBitrate)
  ) {
    delete patch.maxBitrate
  }
  const next = settings.set(patch)
  if (patch.alwaysOnTop !== undefined) player?.win.setAlwaysOnTop(next.alwaysOnTop)
  if (patch.uiScale !== undefined) {
    player?.setScale(next.uiScale)
    buildAppMenu()
  }
  if (patch.cacheLimitMB !== undefined) downloads.evict(currentSongIds())
  if (patch.offlineMode === false) void flushScrobbles()
  broadcast('settings:changed', next)
  tray?.update(nowPlaying, next)
  return next
}

function currentSongIds(): Set<string> {
  return new Set(nowPlaying.song ? [nowPlaying.song.id] : [])
}

async function flushScrobbles(): Promise<void> {
  if (!client || settings.get().offlineMode || scrobbles.size === 0) return
  const c = client
  await scrobbles.flush((id, time) => c.scrobble(id, true, time))
}

async function notifyTrack(song: Song): Promise<void> {
  if (!settings.get().notifications || !Notification.isSupported()) return
  let icon: Electron.NativeImage | undefined
  if (client && song.coverArt && !settings.get().offlineMode) {
    try {
      const res = await net.fetch(client.buildUrl('getCoverArt', { id: song.coverArt, size: 128 }))
      if (res.ok) icon = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()))
    } catch {
      // notification without artwork
    }
  }
  new Notification({
    title: song.title,
    body: [song.artist, song.album].filter(Boolean).join(' — '),
    icon,
    silent: true
  }).show()
}

function importSkins(paths: string[]): string[] {
  const ids = skins.import(paths)
  if (ids.length) {
    broadcast('skins:changed', skins.list())
    const last = ids[ids.length - 1]!
    applySettings({ currentSkin: last })
    sendToPlayer({ type: 'setSkin', url: skins.get(last).url })
  }
  return ids
}

function skinArgs(argv: string[]): string[] {
  return argv.filter((a) => /\.(wsz)$/i.test(a))
}

// ---------- IPC ----------

function handle<A extends unknown[], R>(
  channel: string,
  fn: (event: IpcMainInvokeEvent, ...args: A) => R | Promise<R>
): void {
  ipcMain.handle(channel, (event, ...args) => fn(event, ...(args as A)))
}

function registerIpc(): void {
  handle('session:get', () => session())

  handle('session:login', async (_e, req: LoginRequest) => {
    const creds = { ...req, serverUrl: normalizeServerUrl(req.serverUrl) }
    const candidate = new SubsonicClient(creds, netFetch)
    await candidate.ping()
    credentials.save(creds)
    client = candidate
    broadcast('session:changed', session())
    void flushScrobbles()
    return session()
  })

  handle('session:logout', () => {
    client = null
    credentials.clear()
    sendToPlayer({ type: 'transport', action: 'stop' })
    broadcast('session:changed', session())
    return session()
  })

  // Renderer-side problems (script errors, audio errors) for the diagnostics log.
  handle('log:write', (_e, area: string, message: string) => {
    log(String(area).slice(0, 20), String(message).slice(0, 2000))
  })

  handle('api:call', async (_e, method: ApiMethod, args: unknown[]) => {
    if (!API_METHODS.includes(method)) throw new Error(`Method not allowed: ${method}`)
    if (!client) throw new Error('Not logged in')
    const fn = (client[method] as (...a: unknown[]) => Promise<unknown>).bind(client)
    const t0 = Date.now()
    try {
      const result = await fn(...args)
      const ms = Date.now() - t0
      if (ms > 2000) log('api', `${method} slow: ${ms} ms`)
      return result
    } catch (err) {
      log('api', `${method} failed after ${Date.now() - t0} ms: ${errorText(err)}`)
      throw err
    }
  })

  handle('player:init', () => {
    // Chromium remembers a zoom level per site and reapplies it on load; set
    // ours before the renderer builds Webamp so its first layout is at this scale.
    player?.win.webContents.setZoomFactor(settings.get().uiScale)
    return initPayload()
  })
  const initPayload = (): PlayerInit => ({
    skin: skins.get(settings.get().currentSkin),
    availableSkins: skins.list(),
    volume: settings.get().volume,
    state: playerState.get()
  })
  handle('player:persist', (_e, state: PlayerState & { volume?: number }) => {
    playerState.set({
      queue: state.queue,
      index: state.index,
      windows: state.windows,
      library: state.library,
      albumArt: state.albumArt,
      lyrics: state.lyrics
    })
    if (state.volume !== undefined && state.volume !== settings.get().volume) {
      settings.set({ volume: state.volume })
    }
  })
  handle('player:now-playing', (_e, np: NowPlaying) => {
    const changed = np.song?.id !== nowPlaying.song?.id
    if (changed || np.status !== nowPlaying.status) {
      log(
        'player',
        `${np.status} ${np.song ? `${np.song.id} (${np.song.duration ?? '?'} s)` : '-'}`
      )
    }
    nowPlaying = np
    broadcast('now-playing', np)
    tray?.update(np, settings.get())
    if (changed && np.song && np.status === 'PLAYING') {
      void notifyTrack(np.song)
      if (client && !settings.get().offlineMode) {
        client.scrobble(np.song.id, false).catch(() => undefined)
      }
    }
  })
  handle('player:scrobble', async (_e, id: string, time: number) => {
    if (!client || settings.get().offlineMode) return scrobbles.add(id, time)
    try {
      await client.scrobble(id, true, time)
      void flushScrobbles()
    } catch {
      scrobbles.add(id, time)
    }
  })
  handle('player:hit-rects', (_e, rects: Rectangle[]) => player?.setHitRects(rects))
  handle('player:hide', () => player?.win.hide())
  handle('player:minimize', () => player?.win.minimize())
  handle('player:ready', () => player?.show())
  handle('player:fit', (_e, dx: number, dy: number, w: number, h: number) =>
    player?.fit(dx, dy, w, h)
  )
  handle('player:expand', () => player?.expand() ?? { x: 0, y: 0 })
  handle('player:drag-start', () => player?.dragStart())
  handle('player:drag-end', () => player?.dragEnd())

  handle('skins:list', () => skins.list())
  handle('skins:import-dialog', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Import Winamp skins',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Winamp Classic Skins', extensions: ['wsz', 'zip'] }]
    })
    return res.canceled ? [] : importSkins(res.filePaths)
  })
  handle('skins:import-paths', (_e, paths: string[]) => importSkins(paths))
  handle('skins:delete', (_e, id: string) => {
    skins.delete(id)
    if (settings.get().currentSkin === id) {
      applySettings({ currentSkin: 'default' })
      sendToPlayer({ type: 'setSkin', url: '' })
    }
    broadcast('skins:changed', skins.list())
    return skins.list()
  })
  handle('skins:apply', (_e, id: string) => {
    const skin = skins.get(id)
    applySettings({ currentSkin: skin.id })
    sendToPlayer({ type: 'setSkin', url: skin.url })
  })
  handle('skins:default-selected', () => {
    if (settings.get().currentSkin !== 'default') applySettings({ currentSkin: 'default' })
  })

  handle('downloads:list', () => downloads.list())
  handle('downloads:add', (_e, songs: Song[]) => downloads.enqueue(songs))
  handle('downloads:remove', (_e, ids: string[]) => downloads.remove(ids))
  handle('downloads:clear', () => downloads.clear())
  handle('downloads:usage', () => ({
    used: downloads.usedBytes(),
    limit: settings.get().cacheLimitMB * 1024 * 1024
  }))

  handle('settings:get', () => settings.get())
  handle('settings:set', (_e, patch: Partial<Settings>) => applySettings(patch))
}

// ---------- lifecycle ----------

app.on('second-instance', (_e, argv) => {
  if (!app.isReady()) return
  const files = skinArgs(argv)
  if (files.length) importSkins(files)
  playerWindow().show()
  playerWindow().focus()
})

// macOS: double-clicking a .wsz file
app.on('open-file', (e, path) => {
  e.preventDefault()
  if (app.isReady()) importSkins([path])
  else pendingSkinFiles.push(path)
})

app.on('before-quit', () => {
  quitting = true
  settings.flush()
  playerState.flush()
  downloads?.flush()
})

app.on('window-all-closed', () => {
  // Stay alive in the tray; quit only from the menu.
})

// macOS sends 'activate' while launching, before 'ready'; the window can't exist yet.
app.on('activate', () => {
  if (app.isReady()) playerWindow().show()
})

void app.whenReady().then(() => {
  const saved = credentials.load()
  if (saved) client = new SubsonicClient(saved, netFetch)

  downloads = new DownloadManager(
    join(userData, 'cache'),
    (id) => client?.buildUrl('download', { id }) ?? null,
    () => settings.get().cacheLimitMB * 1024 * 1024
  )
  downloads.on('changed', (list) => broadcast('downloads:changed', list))

  handleNaviProtocol({
    client: () => client,
    downloads,
    skinsDir: join(userData, 'skins'),
    offlineMode: () => settings.get().offlineMode,
    maxBitrate: () => settings.get().maxBitrate,
    onSkinServed: (file) => {
      if (settings.get().currentSkin !== file) applySettings({ currentSkin: file })
    }
  })
  registerIpc()
  buildAppMenu()

  player = openPlayer()
  tray = new AppTray({
    togglePlayer,
    showLibrary: () => showLibrary(true),
    transport: (action) => sendToPlayer({ type: 'transport', action }),
    setSettings: (patch) => applySettings(patch),
    quit: () => app.quit()
  })
  tray.update(nowPlaying, settings.get())

  const files = [...pendingSkinFiles, ...skinArgs(process.argv)]
  if (files.length) importSkins(files)
  void flushScrobbles()
})

function stepScale(dir: 1 | -1): void {
  const i = UI_SCALES.indexOf(settings.get().uiScale as (typeof UI_SCALES)[number])
  const next = UI_SCALES[Math.max(0, Math.min(UI_SCALES.length - 1, (i < 0 ? 0 : i) + dir))]!
  applySettings({ uiScale: next })
}

function buildAppMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Media Library', accelerator: 'CmdOrCtrl+L', click: () => showLibrary() },
        { label: 'Show/Hide Player', accelerator: 'CmdOrCtrl+Shift+P', click: togglePlayer },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'Playback',
      submenu: [
        {
          label: 'Play/Pause',
          accelerator: 'CmdOrCtrl+P',
          click: () => sendToPlayer({ type: 'transport', action: 'playPause' })
        },
        {
          label: 'Next',
          accelerator: 'CmdOrCtrl+Right',
          click: () => sendToPlayer({ type: 'transport', action: 'next' })
        },
        {
          label: 'Previous',
          accelerator: 'CmdOrCtrl+Left',
          click: () => sendToPlayer({ type: 'transport', action: 'previous' })
        },
        {
          label: 'Stop',
          accelerator: 'CmdOrCtrl+.',
          click: () => sendToPlayer({ type: 'transport', action: 'stop' })
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        ...UI_SCALES.map((z): Electron.MenuItemConstructorOptions => ({
          label: `${z}× Size`,
          type: 'radio',
          checked: settings.get().uiScale === z,
          click: () => applySettings({ uiScale: z })
        })),
        { type: 'separator' },
        { label: 'Larger', accelerator: 'CmdOrCtrl+=', click: () => stepScale(1) },
        { label: 'Smaller', accelerator: 'CmdOrCtrl+-', click: () => stepScale(-1) },
        {
          label: 'Actual Size',
          accelerator: 'CmdOrCtrl+0',
          click: () => applySettings({ uiScale: 1 })
        },
        { type: 'separator' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        {
          label: 'Show Diagnostics Log',
          click: () => shell.showItemInFolder(logPath())
        }
      ]
    },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  app.dock?.setMenu(
    Menu.buildFromTemplate([
      { label: 'Media Library', click: () => showLibrary(true) },
      { label: 'Show/Hide Player', click: togglePlayer }
    ])
  )
}
