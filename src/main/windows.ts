import { join } from 'node:path'
import { BrowserWindow, screen, shell } from 'electron'

const isDev = !!process.env['ELECTRON_RENDERER_URL']

function loadPage(win: BrowserWindow, page: 'player' | 'library'): void {
  if (isDev) void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/${page}.html`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
}

const webPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  backgroundThrottling: false
}

function denyNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
}

/**
 * Transparent, frameless window covering the primary display's work area.
 * Webamp draws its windows inside it; empty areas pass clicks through.
 */
export function createPlayerWindow(alwaysOnTop: boolean): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const win = new BrowserWindow({
    ...workArea,
    title: 'Skinamp',
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#00000000',
    alwaysOnTop,
    show: false,
    webPreferences
  })
  win.setIgnoreMouseEvents(true, { forward: true })
  denyNavigation(win)
  loadPage(win, 'player')
  win.once('ready-to-show', () => win.show())

  // Keep the overlay matched to the work area when displays change.
  const refit = (): void => {
    if (!win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().workArea)
  }
  screen.on('display-metrics-changed', refit)
  win.on('closed', () => screen.off('display-metrics-changed', refit))
  return win
}

export function createLibraryWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 760,
    minHeight: 480,
    title: 'Skinamp Library',
    backgroundColor: '#000000',
    show: false,
    webPreferences
  })
  denyNavigation(win)
  loadPage(win, 'library')
  win.once('ready-to-show', () => win.show())
  return win
}
