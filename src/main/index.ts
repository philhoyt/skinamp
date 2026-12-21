import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  type IpcMainInvokeEvent
} from 'electron'
import {
  API_METHODS,
  DEFAULT_SETTINGS,
  type ApiMethod,
  type LoginRequest,
  type NowPlaying,
  type PlayerCommand,
  type SessionInfo,
  type Settings,
  type SkinColors
} from '@shared/ipc'
import type { PersistedPlayerState } from '@shared/bridge'
import type { Song } from '@shared/subsonic-types'
import { DownloadManager } from './cache/downloads'
import { ScrobbleQueue } from './cache/scrobble-queue'
import { CredentialStore } from './credentials'
import { JsonStore } from './json-store'
import { handleNaviProtocol, registerNaviScheme } from './protocol'
import { SkinLibrary } from './skins'
import { SubsonicClient, normalizeServerUrl } from './subsonic/client'
import { AppTray } from './tray'
import { createLibraryWindow, createPlayerWindow } from './windows'

type PlayerState = PersistedPlayerState

registerNaviScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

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
let playerWin: BrowserWindow | null = null
let libraryWin: BrowserWindow | null = null
let tray: AppTray | null = null
let quitting = false
let nowPlaying: NowPlaying = { song: null, status: 'STOPPED' }
let skinColors: SkinColors | null = null
const pendingSkinFiles: string[] = []

// ---------- helpers ----------

function broadcast(channel: string, ...args: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

function session(): SessionInfo {
  const last = credentials.lastServer()
  return { loggedIn: !!client, serverUrl: last.serverUrl, username: last.username }
}

function sendToPlayer(cmd: PlayerCommand): void {
  if (!playerWin || playerWin.isDestroyed()) playerWin = openPlayer()
  if (!playerWin.isVisible()) playerWin.show()
  playerWin.webContents.send('player:command', cmd)
}

function showLibrary(): void {
  if (!libraryWin || libraryWin.isDestroyed()) {
    libraryWin = createLibraryWindow()
    libraryWin.on('close', (e) => {
      if (!quitting) {
        e.preventDefault()
        libraryWin?.hide()
      }
    })
  } else {
    libraryWin.show()
    libraryWin.focus()
  }
}

function openPlayer(): BrowserWindow {
  const win = createPlayerWindow(settings.get().alwaysOnTop)
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  return win
}

function togglePlayer(): void {
  if (!playerWin || playerWin.isDestroyed()) playerWin = openPlayer()
  else if (playerWin.isVisible()) playerWin.hide()
  else playerWin.show()
}

function applySettings(patch: Partial<Settings>): Settings {
  const next = settings.set(patch)
  if (patch.alwaysOnTop !== undefined) playerWin?.setAlwaysOnTop(next.alwaysOnTop)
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
    const candidate = new SubsonicClient(creds, net.fetch as typeof fetch)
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

  handle('api:call', async (_e, method: ApiMethod, args: unknown[]) => {
    if (!API_METHODS.includes(method)) throw new Error(`Method not allowed: ${method}`)
    if (!client) throw new Error('Not logged in')
    const fn = client[method] as (...a: unknown[]) => Promise<unknown>
    return fn.apply(client, args)
  })

  handle('player:command', (_e, cmd: PlayerCommand) => sendToPlayer(cmd))
  handle('player:init', () => ({
    skin: skins.get(settings.get().currentSkin),
    availableSkins: skins.list(),
    volume: settings.get().volume,
    state: playerState.get()
  }))
  handle('player:persist', (_e, state: PlayerState & { volume?: number }) => {
    playerState.set({ queue: state.queue, index: state.index, windows: state.windows })
    if (state.volume !== undefined && state.volume !== settings.get().volume) {
      settings.set({ volume: state.volume })
    }
  })
  handle('player:now-playing', (_e, np: NowPlaying) => {
    const changed = np.song?.id !== nowPlaying.song?.id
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
  handle('player:skin-colors', (_e, colors: SkinColors) => {
    skinColors = colors
    broadcast('skin-colors', colors)
  })
  handle('player:set-ignore-mouse', (e, ignore: boolean) => {
    BrowserWindow.fromWebContents(e.sender)?.setIgnoreMouseEvents(ignore, { forward: true })
  })
  handle('player:hide', () => playerWin?.hide())
  handle('player:minimize', () => playerWin?.minimize())
  handle('player:get-state', () => ({ nowPlaying, skinColors }))

  handle('library:show', () => showLibrary())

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
  const files = skinArgs(argv)
  if (files.length) importSkins(files)
  showLibrary()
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

app.on('activate', () => showLibrary())

void app.whenReady().then(() => {
  const saved = credentials.load()
  if (saved) client = new SubsonicClient(saved, net.fetch as typeof fetch)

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
    onSkinServed: (file) => {
      if (settings.get().currentSkin !== file) applySettings({ currentSkin: file })
    }
  })
  registerIpc()
  buildAppMenu()

  playerWin = openPlayer()
  showLibrary()
  tray = new AppTray({
    togglePlayer,
    showLibrary,
    transport: (action) => sendToPlayer({ type: 'transport', action }),
    setSettings: (patch) => applySettings(patch),
    quit: () => app.quit()
  })
  tray.update(nowPlaying, settings.get())

  const files = [...pendingSkinFiles, ...skinArgs(process.argv)]
  if (files.length) importSkins(files)
  void flushScrobbles()
})

function buildAppMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Show Library', accelerator: 'CmdOrCtrl+L', click: showLibrary },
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
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
