import { createContext, useContext, useRef, type ReactNode } from 'react'
import type { SavedLibraryWindow } from '@shared/bridge'
import { useStore, type Store } from '../store'
import { rectToBox, snapBox, snapEdges, type Box } from '../snap'
import type { GenExColors, PlayerController } from '../webamp-host'
import { ALL_WINDOWS_SELECTOR } from '../webamp-internals'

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
  const playingColor = useStore(player.playingColor)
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
    ...genexVars(genex),
    '--pl-current': playingColor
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
  void player.layout.expandOnDrag(e).then((off) => {
    if (!off) return
    if (!player.layout.isMouseDown || !self) return player.layout.collapse()
    const box = self.getBoundingClientRect()
    const start = { mx: clientX + off.x, my: clientY + off.y, ...store.get() }
    const others = [...document.querySelectorAll<HTMLElement>(ALL_WINDOWS_SELECTOR)]
      .filter((el) => el !== self)
      .map((el) => rectToBox(el.getBoundingClientRect()))
      .filter((r) => r.width > 0)
    const move = (ev: MouseEvent): void => {
      const proposed = {
        x: start.x + ev.clientX - start.mx,
        y: start.y + ev.clientY - start.my,
        width: box.width,
        height: box.height
      }
      const { x, y } = snapBox(proposed, others, {
        width: window.innerWidth,
        height: window.innerHeight
      })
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
  const self = (e.currentTarget as HTMLElement).closest('.sk-window')
  const { clientX, clientY } = e
  void player.layout.expandOnDrag(e).then((off) => {
    if (!off) return
    if (!player.layout.isMouseDown || !self) return player.layout.collapse()
    const start = { mx: clientX + off.x, my: clientY + off.y, ...store.get() }
    const others = [...document.querySelectorAll<HTMLElement>(ALL_WINDOWS_SELECTOR)]
      .filter((el) => el !== self)
      .map((el) => rectToBox(el.getBoundingClientRect()))
      .filter((r) => r.width > 0)
    const screen = { width: window.innerWidth, height: window.innerHeight }
    // Page px for a stored (1x) size, and back.
    const box = (width: number, height: number): Box => ({
      x: start.x,
      y: start.y,
      width: width * zoom,
      height: height * zoom
    })
    const move = (ev: MouseEvent): void => {
      // Mouse deltas are page px; stored sizes are 1x.
      const dx = (ev.clientX - start.mx) / zoom
      const dy = (ev.clientY - start.my) / zoom
      if (square) {
        // Follow whichever edge the mouse pulled further, keeping the picture square.
        let width = Math.max(start.width + dx, start.width + dy)
        const edges = snapEdges(box(width, squareHeight(width)), others, screen)
        // Either edge may snap; take the one that moves the window least.
        const fromRight = edges.right === undefined ? undefined : (edges.right - start.x) / zoom
        const fromBottom =
          edges.bottom === undefined ? undefined : (edges.bottom - start.y) / zoom - squareHeight(0)
        const options = [fromRight, fromBottom].filter((v): v is number => v !== undefined)
        if (options.length) {
          width = options.reduce((a, b) => (Math.abs(a - width) <= Math.abs(b - width) ? a : b))
        }
        width = Math.max(min.width, Math.round(width))
        store.set((w) => ({ ...w, width, height: squareHeight(width) }))
        return
      }
      let width = start.width + dx
      let height = start.height + dy
      const edges = snapEdges(box(width, height), others, screen)
      if (edges.right !== undefined) width = (edges.right - start.x) / zoom
      if (edges.bottom !== undefined) height = (edges.bottom - start.y) / zoom
      width = Math.max(min.width, Math.round(width))
      height = Math.max(min.height, Math.round(height))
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
