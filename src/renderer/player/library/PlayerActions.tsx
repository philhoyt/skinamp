import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { SavedLibraryWindow } from '@shared/bridge'
import { Store } from '../store'
import { ALL_WINDOWS_SELECTOR, MAIN_WINDOW_ID } from '../webamp-internals'
import { useLibrary } from './context'
import { GenFrame } from './GenFrame'
import { PromptProvider } from './Prompt'
import { useTrackActions } from './trackActions'

const PROMPT_ID = 'sk-prompt'
/** As wide as the main window, and tall enough for a two-line question. */
const PROMPT_SIZE = { width: 275, height: 112 }

/**
 * The track actions of the player's own right-click menus (see track-menu.ts).
 * They work with the Media Library closed, so their dialogs get a small window
 * of their own and their messages go to the main window's song display.
 */
export function PlayerActions(): ReactNode {
  return (
    <PromptProvider
      frame={(dialog, cancel) => <PromptWindow cancel={cancel}>{dialog}</PromptWindow>}
    >
      <TrackMenuItems />
    </PromptProvider>
  )
}

function TrackMenuItems(): null {
  const { player, flash, favoritesChanged } = useLibrary()
  const notify = useCallback(
    (msg: string) => {
      flash(msg)
      player.showMessage(msg)
    },
    [flash, player]
  )
  const { menuItems } = useTrackActions({ flash: notify, onFavorites: favoritesChanged })
  // Every render: the items close over the current playlists, stars and downloads.
  useEffect(() => {
    player.trackMenu.items = menuItems
  })
  return null
}

/** A dialog as a Winamp window, docked under the windows below the main window. */
function PromptWindow({
  cancel,
  children
}: {
  cancel: () => void
  children: ReactNode
}): ReactNode {
  const { player } = useLibrary()
  const [store] = useState(
    () => new Store<SavedLibraryWindow>({ ...dockedPosition(), ...PROMPT_SIZE, open: true })
  )
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel

  // Before paint, so the layout counts the window from its first frame.
  useLayoutEffect(() => {
    const untrack = player.layout.track(store)
    const before = player.focused.get()
    player.focused.set(PROMPT_ID)
    // The frame's close button.
    const off = store.subscribe(() => !store.get().open && cancelRef.current())
    return () => {
      off()
      untrack()
      player.focused.set((f) => (f === PROMPT_ID ? before : f))
    }
  }, [player, store])

  return (
    <GenFrame
      id={PROMPT_ID}
      title="SKINAMP"
      player={player}
      store={store}
      zoom={1}
      min={PROMPT_SIZE}
      contentClassName="sk-prompt-content"
    >
      {children}
    </GenFrame>
  )
}

/**
 * Under the lowest window that shares the main window's column, so it covers
 * nothing. With no room left on the screen below, it sits over the bottom of
 * that column instead (library.css keeps it in front).
 */
function dockedPosition(): { x: number; y: number } {
  const main = document.getElementById(MAIN_WINDOW_ID)?.getBoundingClientRect()
  const left = main?.left ?? 0
  const right = left + PROMPT_SIZE.width
  const bottoms = [...document.querySelectorAll(ALL_WINDOWS_SELECTOR)]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.left < right && r.right > left)
    .map((r) => r.bottom)
  const below = Math.max(main?.bottom ?? 0, ...bottoms)
  const lowest = screenBottom() - PROMPT_SIZE.height
  return { x: Math.round(left), y: Math.round(Math.max(0, Math.min(below, lowest))) }
}

/** The bottom edge of the screen's usable area, in page pixels. */
function screenBottom(): number {
  // The page may be zoomed (View > Size); the screen is measured unzoomed.
  const zoom = window.innerHeight ? window.outerHeight / window.innerHeight : 1
  const top = (window.screen as Screen & { availTop?: number }).availTop ?? 0
  return (top + window.screen.availHeight - window.screenY) / (zoom || 1)
}
