import type { SavedLibraryWindow } from '@shared/bridge'
import type { Store } from './store'
import {
  DRAGGABLE_CLASS,
  MAIN_WINDOW_ID,
  MENU_HOST_ID,
  MENU_SELECTOR,
  RESIZE_SELECTOR,
  WINDOW_SELECTOR as WEBAMP_WINDOW_SELECTOR,
  // Every visible Winamp-style window; the native window hugs their union.
  ALL_WINDOWS_SELECTOR as WINDOW_SELECTOR,
  webampActions,
  type WebampActions,
  type WindowPositions
} from './webamp-internals'

interface WebampLike {
  store: {
    getState(): {
      windows: { genWindows: Record<string, { position: { x: number; y: number }; open: boolean }> }
      display: { doubled?: boolean }
    }
    dispatch: unknown
    subscribe(cb: () => void): () => void
  }
}

const bridge = window.skinamp

/** How far a press must travel before it counts as a drag. */
const DRAG_THRESHOLD_PX = 3

type Mode = 'fit' | 'expanding' | 'expanded' | 'native-drag'

/**
 * Keeps the transparent native window exactly the size of the Winamp windows.
 *
 * - Dragging the main window moves the native window (works across displays).
 * - Dragging or resizing any other window first grows the native window to the
 *   screen so Webamp can move it freely (with its own snapping and docking),
 *   then shrinks back when the mouse is released.
 * - Webamp context menus grow the window while they are open.
 */
export class WindowLayout {
  private mode: Mode = 'fit'
  private offset = { x: 0, y: 0 }
  private fitQueued = false
  private lastHitRects = ''
  private mouseDown = false
  private readonly synthetic = new WeakSet<Event>()
  private readonly actions: WebampActions

  constructor(
    private readonly webamp: WebampLike,
    private readonly frames: Store<SavedLibraryWindow>[]
  ) {
    this.actions = webampActions(webamp)
    webamp.store.subscribe(() => this.scheduleFit())
    for (const f of frames) f.subscribe(() => this.scheduleFit())
    document.addEventListener('mousedown', (e) => this.onMouseDown(e), true)
    window.addEventListener('mouseup', () => this.onMouseUp(), true)
    window.addEventListener('blur', () => this.onMouseUp())
    new MutationObserver(() => this.onDomChange()).observe(document.body, {
      childList: true,
      subtree: true
    })
    // Also fires when the UI scale changes: re-fit at the new zoom.
    window.addEventListener('resize', () => this.scheduleFit())
  }

  /** Called once after the first render: size the window, then show it. */
  async start(): Promise<void> {
    await nextFrame()
    this.fitNow()
    await nextFrame()
    this.sendHitRects()
    await bridge.player.ready()
  }

  /** Grow to the screen before an in-window drag (used by the Media Library too). */
  async expand(): Promise<{ x: number; y: number }> {
    if (this.mode === 'expanded') return { x: 0, y: 0 }
    if (this.mode !== 'fit') return { x: 0, y: 0 }
    this.mode = 'expanding'
    const off = await bridge.player.expand()
    this.shiftAll(off.x, off.y)
    this.offset = off
    this.mode = 'expanded'
    this.sendHitRects()
    return off
  }

  /**
   * Expands once a press turns into a drag, and resolves null when the button
   * comes up first. Resizing the native window redraws every Winamp window (a
   * visible flash on Windows), so a plain click must not trigger it.
   */
  expandOnDrag(e: { clientX: number; clientY: number }): Promise<{ x: number; y: number } | null> {
    const { clientX, clientY } = e
    return new Promise((resolve) => {
      const done = (drag: boolean): void => {
        window.removeEventListener('mousemove', onMove, true)
        window.removeEventListener('mouseup', onUp, true)
        window.removeEventListener('blur', onUp)
        if (drag) void this.expand().then(resolve)
        else resolve(null)
      }
      const onMove = (ev: MouseEvent): void => {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) >= DRAG_THRESHOLD_PX) done(true)
      }
      const onUp = (): void => done(false)
      window.addEventListener('mousemove', onMove, true)
      window.addEventListener('mouseup', onUp, true)
      window.addEventListener('blur', onUp)
    })
  }

  /**
   * Counts a window that comes and goes (a dialog) as part of the layout, until
   * the returned function is called.
   */
  track(frame: Store<SavedLibraryWindow>): () => void {
    this.frames.push(frame)
    const off = frame.subscribe(() => this.scheduleFit())
    this.scheduleFit()
    return () => {
      off()
      const i = this.frames.indexOf(frame)
      if (i >= 0) this.frames.splice(i, 1)
      this.scheduleFit()
    }
  }

  collapse(): void {
    if (this.mode !== 'expanded') return
    if (document.querySelector(MENU_SELECTOR)) return
    this.mode = 'fit'
    this.scheduleFit()
  }

  get isMouseDown(): boolean {
    return this.mouseDown
  }

  // ---------- fitting ----------

  scheduleFit(): void {
    if (this.fitQueued || this.mode !== 'fit') return
    this.fitQueued = true
    requestAnimationFrame(() => {
      this.fitQueued = false
      if (this.mode === 'fit') this.fitNow()
      requestAnimationFrame(() => this.sendHitRects())
    })
  }

  private bounds(): { left: number; top: number; right: number; bottom: number } | null {
    let box: { left: number; top: number; right: number; bottom: number } | null = null
    for (const el of document.querySelectorAll<HTMLElement>(WINDOW_SELECTOR)) {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      box = box
        ? {
            left: Math.min(box.left, r.left),
            top: Math.min(box.top, r.top),
            right: Math.max(box.right, r.right),
            bottom: Math.max(box.bottom, r.bottom)
          }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }
    return box
  }

  private fitNow(): void {
    const box = this.bounds()
    if (!box) return
    const left = Math.floor(box.left)
    const top = Math.floor(box.top)
    const width = Math.ceil(box.right) - left
    const height = Math.ceil(box.bottom) - top
    if (left === 0 && top === 0 && width === window.innerWidth && height === window.innerHeight) {
      return
    }
    // Move content to the origin first so it always stays inside the viewport
    // (Webamp re-stacks windows that fall outside it).
    if (left || top) this.shiftAll(-left, -top)
    void bridge.player.fit(left, top, width, height)
  }

  private shiftAll(dx: number, dy: number): void {
    if (!dx && !dy) return
    const { genWindows } = this.webamp.store.getState().windows
    const positions: WindowPositions = {}
    for (const [id, w] of Object.entries(genWindows)) {
      positions[id] = { x: w.position.x + dx, y: w.position.y + dy }
    }
    this.actions.moveWindows(positions)
    for (const f of this.frames) f.set((w) => ({ ...w, x: w.x + dx, y: w.y + dy }))
  }

  // ---------- dragging ----------

  private onMouseDown(e: MouseEvent): void {
    if (this.synthetic.has(e)) return
    this.mouseDown = true
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    const inWebamp = !!target.closest(WEBAMP_WINDOW_SELECTOR)
    if (!inWebamp) return
    const isResize = !!target.closest(RESIZE_SELECTOR)
    const dragEl = draggableFor(target)
    if (!dragEl && !isResize) return

    if (dragEl && target.closest(`#${MAIN_WINDOW_ID}`)) {
      // Main window: move the whole player natively, like docked Winamp windows.
      e.stopImmediatePropagation()
      e.preventDefault()
      this.mode = 'native-drag'
      void bridge.player.dragStart()
      return
    }
    if (this.mode !== 'fit') return
    // Other windows: give Webamp the whole screen, then replay the mousedown.
    e.stopImmediatePropagation()
    e.preventDefault()
    const init: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      screenX: e.screenX,
      screenY: e.screenY,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey
    }
    const { clientX, clientY } = e
    void this.expandOnDrag(e).then((off) => {
      if (!off) return
      if (!this.mouseDown) return this.collapse()
      const replay = new MouseEvent('mousedown', {
        ...init,
        clientX: clientX + off.x,
        clientY: clientY + off.y
      })
      this.synthetic.add(replay)
      ;(isResize ? target : (dragEl ?? target)).dispatchEvent(replay)
    })
  }

  private onMouseUp(): void {
    this.mouseDown = false
    if (this.mode === 'native-drag') {
      void bridge.player.dragEnd()
      this.mode = 'fit'
      return
    }
    // Let Webamp finish its own mouseup handling before shrinking.
    setTimeout(() => this.collapse(), 0)
  }

  // ---------- menus ----------

  private onDomChange(): void {
    const menu = document.querySelector<HTMLElement>(MENU_SELECTOR)
    const host = document.getElementById(MENU_HOST_ID)
    if (menu && this.mode === 'fit') {
      void this.expand().then((off) => {
        // The menu was placed in the old coordinates; move it with the content.
        if (host) host.style.transform = `translate(${off.x}px, ${off.y}px)`
      })
    } else if (!menu && this.mode === 'expanded' && !this.mouseDown) {
      if (host) host.style.transform = ''
      this.collapse()
    }
  }

  // ---------- click-through ----------

  /**
   * Tells the main process which parts of the window are Winamp windows so the
   * transparent gaps between them pass clicks through. While expanded (a drag
   * or menu is in progress) the whole window takes clicks.
   */
  private sendHitRects(): void {
    const rects =
      this.mode === 'fit'
        ? [...document.querySelectorAll<HTMLElement>(`${WINDOW_SELECTOR}, ${MENU_SELECTOR}`)]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0 && r.height > 0)
            .map((r) => ({
              x: Math.floor(r.left),
              y: Math.floor(r.top),
              width: Math.ceil(r.width),
              height: Math.ceil(r.height)
            }))
        : [{ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }]
    const key = JSON.stringify(rects)
    if (key === this.lastHitRects) return
    this.lastHitRects = key
    void bridge.player.setHitRects(rects)
  }
}

/**
 * Webamp only drags when the pressed element itself has the `draggable` class, so
 * presses on unnamed decoration inside a title bar (like the playlist title
 * graphic) do nothing. Treat those as presses on their draggable parent.
 */
function draggableFor(target: HTMLElement): HTMLElement | null {
  if (target.classList.contains(DRAGGABLE_CLASS)) return target
  const parent = target.parentElement
  if (!target.id && !target.className && parent?.classList.contains(DRAGGABLE_CLASS)) return parent
  return null
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()))
}
