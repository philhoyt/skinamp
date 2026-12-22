import { createContext, useContext, useRef, type ReactNode } from 'react'
import type { SavedLibraryWindow } from '@shared/bridge'
import { useStore, type Store } from '../store'
import type { GenExColors, PlayerController } from '../webamp-host'

const SNAP = 10

/** gen.bmp frame thickness: what a window adds around its content area. */
const CHROME = { width: 11 + 8, height: 20 + 14 }

/** Window height whose content area is square for this width. */
export function squareHeight(width: number): number {
  return width - CHROME.width + CHROME.height
}

/**
 * Zoom applied inside a frame. The library counter-zooms the page's UI scale so
 * it stays at normal size while the Winamp windows are enlarged; code that
 * turns mouse deltas into sizes divides by this.
 */
export const ZoomContext = createContext(1)

export function useFrameZoom(): number {
  return useContext(ZoomContext)
}

interface Props {
  /** DOM id; also used as the focus id. */
  id: string
  title: string
  player: PlayerController
  store: Store<SavedLibraryWindow>
  /** Zoom of the frame's contents relative to the page (1 = scale with the player). */
  zoom: number
  min: { width: number; height: number }
  contentClassName?: string
  /** Keep the content area square while resizing (album covers). */
  square?: boolean
  children: ReactNode
}

/**
 * A Winamp "generic" window drawn with the skin's gen.bmp (Webamp's skin CSS
 * targets `#webamp .gen-window`), positioned in page pixels like Webamp's own
 * windows. Width and height are stored at 1x; the outer box is scaled by zoom.
 */
export function GenFrame({
  id,
  title,
  player,
  store,
  zoom,
  min,
  contentClassName = '',
  square = false,
  children
}: Props): ReactNode {
  const win = useStore(store)
  const genex = useStore(player.genex)
  const focused = useStore(player.focused)
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = focused === id

  if (!win.open) return null
  // Also corrects sizes saved before the lock existed.
  const height = square ? squareHeight(win.width) : win.height

  const outer = {
    transform: `translate(${win.x}px, ${win.y}px)`,
    width: win.width * zoom,
    height: height * zoom,
    // Like Winamp, the focused window draws above the others.
    zIndex: selected ? 5 : -1,
    ...genexVars(genex)
  } as React.CSSProperties

  return (
    <div id={id} ref={rootRef} className="sk-window" style={outer}>
      <div
        className={`gen-window ${selected ? 'selected' : ''}`}
        style={{ zoom, width: win.width, height }}
      >
        <div className="gen-top" onMouseDown={(e) => startMove(e, player, store)}>
          <div className="gen-top-left" />
          <div className="gen-top-left-fill" />
          <div className="gen-top-left-end" />
          <div className="gen-top-title">
            {title.split('').map((c, i) => (
              <div
                key={i}
                className={`gen-text-letter gen-text-${c === ' ' ? 'space' : c.toLowerCase()}`}
              />
            ))}
          </div>
          <div className="gen-top-right-end" />
          <div className="gen-top-right-fill" />
          <div className="gen-top-right">
            <div
              className="gen-close selected"
              title="Close"
              onMouseDown={(e) => {
                e.stopPropagation()
                e.currentTarget.classList.add('winamp-active')
              }}
              onMouseUp={(e) => e.currentTarget.classList.remove('winamp-active')}
              onClick={() => store.set((w) => ({ ...w, open: false }))}
            />
          </div>
        </div>
        <div className="gen-middle">
          <div className="gen-middle-left">
            <div className="gen-middle-left-bottom" />
          </div>
          <div className={`gen-middle-center ${contentClassName}`}>
            <ZoomContext.Provider value={zoom}>{children}</ZoomContext.Provider>
          </div>
          <div className="gen-middle-right">
            <div className="gen-middle-right-bottom" />
          </div>
        </div>
        <div className="gen-bottom">
          <div className="gen-bottom-left" />
          <div className="gen-bottom-right">
            <div
              className="sk-resize"
              onMouseDown={(e) => startResize(e, player, store, zoom, min, square)}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

/** Drag a frame; edges snap to the other windows and the screen. Positions are page px. */
function startMove(
  e: React.MouseEvent,
  player: PlayerController,
  store: Store<SavedLibraryWindow>
): void {
  if (e.button !== 0) return
  e.preventDefault()
  const self = (e.currentTarget as HTMLElement).closest('.sk-window')
  const { clientX, clientY } = e
  void player.layout.expand().then((off) => {
    if (!player.layout.isMouseDown || !self) return
    const box = self.getBoundingClientRect()
    const start = { mx: clientX + off.x, my: clientY + off.y, ...store.get() }
    const others = [...document.querySelectorAll<HTMLElement>('#webamp .window, .sk-window')]
      .filter((el) => el !== self)
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
    const move = (ev: MouseEvent): void => {
      let x = start.x + ev.clientX - start.mx
      let y = start.y + ev.clientY - start.my
      ;[x, y] = snap(x, y, box.width, box.height, others)
      store.set((w) => ({ ...w, x: Math.round(x), y: Math.round(y) }))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
}

function startResize(
  e: React.MouseEvent,
  player: PlayerController,
  store: Store<SavedLibraryWindow>,
  zoom: number,
  min: { width: number; height: number },
  square: boolean
): void {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const { clientX, clientY } = e
  void player.layout.expand().then((off) => {
    if (!player.layout.isMouseDown) return
    const start = { mx: clientX + off.x, my: clientY + off.y, ...store.get() }
    const move = (ev: MouseEvent): void => {
      // Mouse deltas are page px; stored sizes are 1x.
      const dx = (ev.clientX - start.mx) / zoom
      const dy = (ev.clientY - start.my) / zoom
      if (square) {
        // Follow whichever edge the mouse pulled further, keeping the picture square.
        const side = Math.max(start.width + dx, start.width + dy)
        const width = Math.max(min.width, Math.round(side))
        store.set((w) => ({ ...w, width, height: squareHeight(width) }))
        return
      }
      const width = Math.max(min.width, Math.round(start.width + dx))
      const height = Math.max(min.height, Math.round(start.height + dy))
      store.set((w) => ({ ...w, width, height }))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
}

function snap(x: number, y: number, w: number, h: number, others: DOMRect[]): [number, number] {
  const xs: number[] = [0, window.innerWidth - w]
  const ys: number[] = [0, window.innerHeight - h]
  for (const r of others) {
    xs.push(r.right, r.left - w, r.left, r.right - w)
    ys.push(r.bottom, r.top - h, r.top, r.bottom - h)
  }
  const near = (v: number, list: number[]): number => {
    for (const c of list) if (Math.abs(v - c) < SNAP) return c
    return v
  }
  return [near(x, xs), near(y, ys)]
}

const DEFAULT_GENEX: GenExColors = {
  itemBackground: '#000000',
  itemForeground: '#00ff00',
  windowBackground: '#383850',
  buttonText: '#ffffff',
  windowText: '#ffffff',
  divider: '#5a5a7a',
  playlistSelection: '#0000c6',
  listHeaderBackground: '#4a4a66',
  listHeaderText: '#ffffff',
  listHeaderFrameTopAndLeft: '#76769a',
  listHeaderFrameBottomAndRight: '#24243a',
  listHeaderFramePressed: '#383850',
  listHeaderDeadArea: '#383850',
  scrollbarOne: '#4a4a66',
  scrollbarTwo: '#76769a',
  pressedScrollbarOne: '#24243a',
  pressedScrollbarTwo: '#4a4a66',
  scrollbarDeadArea: '#000000',
  listTextHighlighted: '#ffffff',
  listTextHighlightedBackground: '#0000c6',
  listTextSelected: '#ffffff',
  listTextSelectedBackground: '#0000c6'
}

/** The skin's genex.bmp colors as --gx-* CSS variables. */
function genexVars(g: GenExColors | null): Record<string, string> {
  return Object.fromEntries(
    Object.entries(g ?? DEFAULT_GENEX).map(([k, v]) => [
      `--gx-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`,
      v
    ])
  )
}
