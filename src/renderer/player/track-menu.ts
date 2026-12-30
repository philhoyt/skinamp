import type { Song } from '@shared/subsonic-types'
import type { MenuItem } from './library/Menu'
import {
  MENU_LIST_SELECTOR,
  MILKDROP_MENU_LABEL,
  TRACK_CELL_SELECTOR,
  TRACK_TITLES_SELECTOR,
  webampActions,
  type WebampInstance
} from './webamp-internals'

/** Put on the menu when it shows track actions only; library.css hides Webamp's own items. */
export const TRACK_MENU_CLASS = 'sk-track-menu'
/** Opens a submenu on the left of its item (library.css). */
const FLIP_CLASS = 'sk-flip'
export const CURRENT_TRACK_LABEL = 'Current track'

/** Filled in by the React side, which knows the playlists, favorites and downloads. */
export interface TrackMenu {
  items: ((songs: Song[]) => MenuItem[]) | null
}

/**
 * Track actions in Webamp's right-click menu. Webamp opens its main menu for a
 * right-click anywhere, and has no menu for playlist rows. So:
 *
 * - on a playlist row, the menu shows the actions instead, for that row or, when
 *   it is part of the selection, for every selected row;
 * - anywhere else, the main menu gains a "Current track" submenu.
 *
 * Webamp's menus are plain lists whose submenus open with CSS, so the items are
 * added as DOM, like the window items in webamp-host.
 */
export function installTrackMenu(
  webamp: WebampInstance,
  songOf: (trackId: number) => Song | undefined,
  menu: TrackMenu
): void {
  const actions = webampActions(webamp)
  /** Playlist position of the row the menu was opened on, or null when it was not on a row. */
  let row: number | null = null
  document.addEventListener('mousedown', () => (row = null), true)
  /** The menu was opened with Ctrl held: on a Mac, that is how a one-button mouse right-clicks. */
  let ctrl = false
  document.addEventListener(
    'contextmenu',
    (e) => {
      row = rowIndex(e.target)
      ctrl = e.ctrlKey
    },
    true
  )

  new MutationObserver(() => {
    for (const list of document.querySelectorAll<HTMLElement>(MENU_LIST_SELECTOR)) {
      if (list.dataset.skTrack !== undefined) continue
      // Only the main menu: shuffle, repeat and Milkdrop have small menus of their own.
      if (![...list.children].some((li) => li.textContent === MILKDROP_MENU_LABEL)) continue
      list.dataset.skTrack = ''
      const { playlist } = webamp.store.getState()
      let ids: number[] = playlist.currentTrack === null ? [] : [playlist.currentTrack]
      const onRow = row === null ? undefined : playlist.trackOrder[row]
      if (onRow !== undefined) {
        const selected = new Set(playlist.selectedTracks)
        if (!selected.has(onRow) && ctrl && selected.size) {
          // Webamp took the Ctrl mouse-down as "take this row out of the
          // selection". The menu is for the whole selection, so put it back.
          actions.toggleTrack(row!)
          selected.add(onRow)
        }
        ids = selected.has(onRow) ? playlist.trackOrder.filter((id) => selected.has(id)) : [onRow]
        // Webamp selects a row on mouse down, but that event can miss the row
        // (see rowIndex), so make sure the highlight is on what the menu acts on.
        if (!selected.has(onRow)) actions.selectTrack(row!)
      }
      const songs = ids.map(songOf).filter((s): s is Song => !!s)
      const items = songs.length ? (menu.items?.(songs) ?? []) : []
      if (!items.length) continue
      if (onRow !== undefined) {
        list.classList.add(TRACK_MENU_CLASS)
        list.prepend(...render(items))
      } else {
        list.prepend(
          ...render([{ label: CURRENT_TRACK_LABEL, submenu: items }, { separator: true }])
        )
      }
    }
  }).observe(document.body, { childList: true, subtree: true })
}

/**
 * The playlist position of the row under a right-click, read from the number
 * Webamp prints in front of each title. Webamp's own selection is not enough:
 * the first press on the playlist after using the Media Library redraws the
 * windows, and the mouse-down that would select the row never reaches it.
 */
function rowIndex(target: EventTarget | null): number | null {
  const cell = (target as Element | null)?.closest?.(TRACK_CELL_SELECTOR)
  const column = cell?.parentElement
  if (!cell || !column) return null
  // The lengths are a second column; the title is the cell at the same height.
  const titles = column.parentElement?.querySelector(TRACK_TITLES_SELECTOR)
  const title = titles?.children[[...column.children].indexOf(cell)]
  const number = parseInt(title?.textContent ?? '', 10)
  return Number.isInteger(number) && number > 0 ? number - 1 : null
}

/**
 * Webamp opens every submenu to the right and downwards. Called once the
 * submenu shows: with the player at a screen edge it opens to the left, or
 * moves up, instead of running off the screen.
 */
function keepOnScreen(sub: HTMLElement): void {
  sub.classList.remove(FLIP_CLASS)
  sub.style.top = ''
  const box = sub.getBoundingClientRect()
  if (box.right > window.innerWidth && box.width < box.left) sub.classList.add(FLIP_CLASS)
  const over = box.bottom - window.innerHeight
  if (over > 0) sub.style.top = `${-Math.min(over, box.top)}px`
}

/** Menu items as the list items Webamp's menu CSS expects. */
function render(items: MenuItem[], top = true): HTMLLIElement[] {
  return items
    .filter((item) => !item.disabled)
    .map((item) => {
      const li = document.createElement('li')
      if (top) li.dataset.skTrack = ''
      if (item.separator) {
        li.className = 'hr'
        li.append(document.createElement('hr'))
      } else if (item.submenu) {
        li.className = 'parent'
        const sub = document.createElement('ul')
        sub.append(...render(item.submenu, false))
        li.append(sub, item.label ?? '')
        li.addEventListener('mouseenter', () => keepOnScreen(sub))
      } else {
        li.textContent = item.label ?? ''
        if (item.checked) li.classList.add('checked')
        // Webamp closes the menu itself on any click.
        li.addEventListener('click', () => item.onClick?.())
      }
      return li
    })
}
