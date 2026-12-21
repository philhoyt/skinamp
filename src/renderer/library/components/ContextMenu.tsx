import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  onClick?: () => void
  disabled?: boolean
  separator?: boolean
}

interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

const MenuContext = createContext<(e: React.MouseEvent, items: MenuItem[]) => void>(() => {})

export function useContextMenu(): (e: React.MouseEvent, items: MenuItem[]) => void {
  return useContext(MenuContext)
}

export function ContextMenuProvider({ children }: { children: ReactNode }): ReactNode {
  const [menu, setMenu] = useState<MenuState | null>(null)

  const open = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault()
    e.stopPropagation()
    const x = Math.min(e.clientX, window.innerWidth - 220)
    const y = Math.min(e.clientY, window.innerHeight - items.length * 28 - 10)
    setMenu({ x, y, items })
  }, [])

  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  return (
    <MenuContext.Provider value={open}>
      {children}
      {menu && (
        <ul className="context-menu" style={{ left: menu.x, top: Math.max(4, menu.y) }} role="menu">
          {menu.items.map((item, i) =>
            item.separator ? (
              <li key={i} className="sep" role="separator" />
            ) : (
              <li
                key={i}
                role="menuitem"
                className={item.disabled ? 'disabled' : ''}
                onClick={() => {
                  if (item.disabled) return
                  setMenu(null)
                  item.onClick?.()
                }}
              >
                {item.label}
              </li>
            )
          )}
        </ul>
      )}
    </MenuContext.Provider>
  )
}
