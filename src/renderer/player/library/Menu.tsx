import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'

export interface MenuItem {
  label?: string
  onClick?: () => void
  disabled?: boolean
  checked?: boolean
  separator?: boolean
  submenu?: MenuItem[]
}

type OpenMenu = (e: { clientX: number; clientY: number }, items: MenuItem[]) => void

const MenuCtx = createContext<OpenMenu>(() => {})

export function useMenu(): OpenMenu {
  return useContext(MenuCtx)
}

/**
 * Winamp-style popup menus, kept inside the Media Library window so the
 * native window never has to grow for them.
 */
export function MenuProvider({
  bounds,
  zoom = 1,
  children
}: {
  bounds: () => DOMRect | null
  /** Zoom of the menu relative to the page; positions stay in page px. */
  zoom?: number
  children: ReactNode
}): ReactNode {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const open = useCallback<OpenMenu>(
    (e, items) => setMenu({ x: e.clientX, y: e.clientY, items }),
    []
  )

  useEffect(() => {
    if (!menu) return
    const close = (ev: Event): void => {
      if ((ev.target as HTMLElement | null)?.closest?.('.ml-menu')) return
      setMenu(null)
    }
    const key = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', key, true)
    }
  }, [menu])

  return (
    <MenuCtx.Provider value={open}>
      {children}
      {menu &&
        createPortal(
          // Outside #ml-window: its transform would break position: fixed.
          <div className="ml-menu-layer" style={{ zoom }}>
            <MenuList
              items={menu.items}
              x={menu.x}
              y={menu.y}
              zoom={zoom}
              bounds={bounds}
              onDone={() => setMenu(null)}
            />
          </div>,
          document.getElementById('ml-host') ?? document.body
        )}
    </MenuCtx.Provider>
  )
}

function MenuList({
  items,
  x,
  y,
  zoom,
  bounds,
  onDone
}: {
  items: MenuItem[]
  x: number
  y: number
  zoom: number
  bounds: () => DOMRect | null
  onDone: () => void
}): ReactNode {
  const ref = useRef<HTMLUListElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [sub, setSub] = useState<{ index: number; x: number; y: number } | null>(null)

  // Keep the menu inside the library window: flip/clamp like Windows menus do.
  useLayoutEffect(() => {
    const el = ref.current
    const b = bounds()
    if (!el || !b) return
    const r = el.getBoundingClientRect()
    let nx = x
    let ny = y
    if (nx + r.width > b.right) nx = Math.max(b.left, x - r.width)
    if (ny + r.height > b.bottom) ny = Math.max(b.top, b.bottom - r.height)
    setPos({ x: nx, y: ny })
  }, [x, y, bounds, items])

  return (
    <>
      <ul
        className="ml-menu"
        ref={ref}
        style={{ left: pos.x / zoom, top: pos.y / zoom }}
        role="menu"
      >
        {items.map((item, i) =>
          item.separator ? (
            <li key={i} className="hr" role="separator">
              <hr />
            </li>
          ) : (
            <li
              key={i}
              role="menuitem"
              className={[
                item.disabled ? 'disabled' : '',
                item.checked ? 'checked' : '',
                item.submenu ? 'parent' : '',
                sub?.index === i ? 'open' : ''
              ].join(' ')}
              onMouseEnter={(e) => {
                if (!item.submenu) return setSub(null)
                const r = e.currentTarget.getBoundingClientRect()
                setSub({ index: i, x: r.right - 3, y: r.top - 3 })
              }}
              onMouseUp={() => {
                if (item.disabled || item.submenu) return
                onDone()
                item.onClick?.()
              }}
            >
              {item.label}
            </li>
          )
        )}
      </ul>
      {sub && items[sub.index]?.submenu && (
        <MenuList
          items={items[sub.index]!.submenu!}
          x={sub.x}
          y={sub.y}
          zoom={zoom}
          bounds={bounds}
          onDone={onDone}
        />
      )}
    </>
  )
}
