import { join } from 'node:path'
import { BrowserWindow, screen, shell, type Rectangle } from 'electron'

const isDev = !!process.env['ELECTRON_RENDERER_URL']
const SNAP = 10
/** Size used before the renderer measures Webamp; big enough that Webamp never re-stacks windows. */
const INITIAL = { width: 1200, height: 800 }

export interface Point {
  x: number
  y: number
}

function onScreen(p: Point): boolean {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    return p.x >= a.x - 50 && p.x < a.x + a.width - 50 && p.y >= a.y && p.y < a.y + a.height - 20
  })
}

/** Snaps a rectangle's edges to the work-area edges when within SNAP pixels (Winamp-style). */
export function snapToArea(r: Rectangle, area: Rectangle): Point {
  let { x, y } = r
  if (Math.abs(x - area.x) < SNAP) x = area.x
  if (Math.abs(x + r.width - (area.x + area.width)) < SNAP) x = area.x + area.width - r.width
  if (Math.abs(y - area.y) < SNAP) y = area.y
  if (Math.abs(y + r.height - (area.y + area.height)) < SNAP) y = area.y + area.height - r.height
  return { x, y }
}

/**
 * The player is one transparent, frameless window sized to exactly cover the
 * Winamp windows (main, EQ, playlist, Milkdrop, Media Library). The renderer
 * tells it to fit after every layout change, and to expand to the screen while
 * the user drags or resizes an individual Winamp window.
 */
export class PlayerWindow {
  readonly win: BrowserWindow
  private dragTimer: NodeJS.Timeout | null = null
  private hitTimer: NodeJS.Timeout | null = null
  private hitRects: Rectangle[] = []
  private ignoring = false

  constructor(opts: {
    alwaysOnTop: boolean
    scale: number
    position?: Point
    onMoved: (p: Point) => void
  }) {
    const primary = screen.getPrimaryDisplay().workArea
    const pos =
      opts.position && onScreen(opts.position)
        ? opts.position
        : { x: primary.x + Math.round((primary.width - 275) / 2), y: primary.y + 80 }
    this.onMoved = opts.onMoved
    this.win = new BrowserWindow({
      ...pos,
      // Start big enough for the layout at this scale: if the page is smaller
      // than the Winamp windows, Webamp re-stacks them.
      width: Math.round(INITIAL.width * opts.scale),
      height: Math.round(INITIAL.height * opts.scale),
      title: 'Winamp',
      frame: false,
      // macOS rounds frameless windows by default, clipping the skin's corners.
      roundedCorners: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      thickFrame: false,
      backgroundColor: '#00000000',
      alwaysOnTop: opts.alwaysOnTop,
      show: false,
      // macOS: let the first click on an inactive player start a drag or press a button.
      acceptFirstMouse: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        zoomFactor: opts.scale
      }
    })
    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    this.win.webContents.on('will-navigate', (e) => e.preventDefault())
    if (isDev) void this.win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/player.html`)
    else void this.win.loadFile(join(__dirname, '../renderer/player.html'))
    // Fallback in case the renderer never reports ready.
    setTimeout(() => this.show(), 4000)
    this.startHitTesting()
  }

  private readonly onMoved: (p: Point) => void
  private shown = false

  show(): void {
    if (this.win.isDestroyed()) return
    if (!this.shown) {
      this.shown = true
      this.win.show()
    }
  }

  /** Move the origin by (dx, dy) and set the size: the renderer already shifted its content. */
  fit(dx: number, dy: number, width: number, height: number): void {
    // The renderer measures in CSS pixels; the window is in screen points.
    const z = this.zoom
    dx *= z
    dy *= z
    width *= z
    height *= z
    const b = this.win.getBounds()
    const next = {
      x: Math.round(b.x + dx),
      y: Math.round(b.y + dy),
      width: Math.max(1, Math.ceil(width)),
      height: Math.max(1, Math.ceil(height))
    }
    if (next.x === b.x && next.y === b.y && next.width === b.width && next.height === b.height)
      return
    this.win.setBounds(next)
    if (dx || dy) this.onMoved({ x: next.x, y: next.y })
  }

  /** Grow to the current display's work area; returns how far the old origin sits inside it. */
  expand(): Point {
    const b = this.win.getBounds()
    const area = screen.getDisplayMatching(b).workArea
    this.win.setBounds(area)
    const z = this.zoom
    return { x: (b.x - area.x) / z, y: (b.y - area.y) / z }
  }

  private get zoom(): number {
    return this.win.isDestroyed() ? 1 : this.win.webContents.getZoomFactor()
  }

  /**
   * Zoom the whole UI. The window grows first so the page never gets smaller
   * than the Winamp windows (Webamp would re-stack them); the renderer then
   * re-fits it.
   */
  setScale(scale: number): void {
    const old = this.zoom
    if (old === scale) return
    const b = this.win.getBounds()
    const f = scale / old
    this.win.setBounds({ ...b, width: Math.round(b.width * f), height: Math.round(b.height * f) })
    this.win.webContents.setZoomFactor(scale)
  }

  /**
   * Areas of the window (in window coordinates) that belong to Winamp windows.
   * Everything else is transparent and lets clicks through to what is behind.
   */
  setHitRects(rects: Rectangle[]): void {
    this.hitRects = rects
    this.updateClickThrough()
  }

  /**
   * Polls the cursor instead of relying on forwarded mouse moves: macOS stops
   * forwarding them while another app is active, which left the player
   * ignoring the very click meant to activate it.
   */
  private startHitTesting(): void {
    this.hitTimer = setInterval(() => this.updateClickThrough(), 30)
    this.win.on('closed', () => this.hitTimer && clearInterval(this.hitTimer))
  }

  private updateClickThrough(): void {
    if (this.win.isDestroyed() || !this.win.isVisible()) return
    const ignore = !hitTest(
      screen.getCursorScreenPoint(),
      this.win.getBounds(),
      this.hitRects,
      this.zoom
    )
    if (ignore === this.ignoring) return
    this.ignoring = ignore
    // forward: keep hover effects working while clicks pass through.
    this.win.setIgnoreMouseEvents(ignore, { forward: true })
  }

  /** Native drag: the window follows the cursor until dragEnd(). Works across displays. */
  dragStart(): void {
    this.dragEnd()
    const start = screen.getCursorScreenPoint()
    const b = this.win.getBounds()
    const off = { x: start.x - b.x, y: start.y - b.y }
    this.dragTimer = setInterval(() => {
      if (this.win.isDestroyed()) return this.dragEnd()
      const c = screen.getCursorScreenPoint()
      const { width, height } = this.win.getBounds()
      const raw = { x: c.x - off.x, y: c.y - off.y, width, height }
      const p = snapToArea(raw, screen.getDisplayNearestPoint(c).workArea)
      this.win.setPosition(Math.round(p.x), Math.round(p.y))
    }, 8)
  }

  dragEnd(): void {
    if (!this.dragTimer) return
    clearInterval(this.dragTimer)
    this.dragTimer = null
    const b = this.win.getBounds()
    this.onMoved({ x: b.x, y: b.y })
  }
}

/** True when the cursor (screen points) is over one of the window-relative rects (CSS px). */
export function hitTest(cursor: Point, bounds: Rectangle, rects: Rectangle[], zoom = 1): boolean {
  // Rects are in CSS pixels; the cursor and bounds in screen points.
  const x = (cursor.x - bounds.x) / zoom
  const y = (cursor.y - bounds.y) / zoom
  return rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)
}
