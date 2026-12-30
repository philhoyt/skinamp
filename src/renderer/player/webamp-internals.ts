/**
 * Everything Skinamp uses that Webamp does not document: private audio fields,
 * Redux action names, and DOM ids and classes. All of it was read from Webamp
 * 2.3.1, which package.json pins exactly.
 *
 * When upgrading Webamp, this is the file to re-check. Every lookup returns
 * null when it does not find what it expects, so callers fall back to Webamp's
 * normal behaviour and log that they did.
 */
import type Webamp from 'webamp/butterchurn'

export type WebampInstance = InstanceType<typeof Webamp>

// ---------- audio graph ----------

/** Webamp's `media._source`: the object that owns its single <audio> element. */
export interface ElementSource {
  _audio: HTMLAudioElement
  _context: AudioContext
  _destination: AudioNode
  loadUrl(url: string): Promise<void>
  play(): Promise<void>
  _setStatus(status: string): void
}

interface MediaInternals {
  _context?: AudioContext
  _gainNode?: GainNode
  _source?: Partial<ElementSource>
}

function media(webamp: unknown): MediaInternals | undefined {
  return (webamp as { media?: MediaInternals } | null)?.media
}

/** The source gapless playback patches, or null if this Webamp has a different one. */
export function elementSource(webamp: unknown): ElementSource | null {
  const source = media(webamp)?._source
  if (
    !source?._audio ||
    !source._context ||
    !source._destination ||
    typeof source.loadUrl !== 'function' ||
    typeof source.play !== 'function' ||
    typeof source._setStatus !== 'function'
  ) {
    return null
  }
  return source as ElementSource
}

/** Webamp's volume control, the last node before the speakers. */
export function volumeNode(webamp: unknown): { context: AudioContext; volume: GainNode } | null {
  const m = media(webamp)
  if (!m?._context || !m._gainNode) return null
  return { context: m._context, volume: m._gainNode }
}

// ---------- Redux actions ----------

/** Dispatched by Webamp itself when the user picks the base skin from its menu. */
export const LOAD_DEFAULT_SKIN = 'LOAD_DEFAULT_SKIN'

export type WindowPositions = Record<string, { x: number; y: number }>

export interface WebampActions {
  loadDefaultSkin(): void
  /** Deselects every Webamp window (one of ours took the focus). */
  clearFocus(): void
  scrollPlaylist(position: number): void
  /** Moves windows to absolute positions, keyed by Webamp window id. */
  moveWindows(positions: WindowPositions): void
  resizeWindow(windowId: string, size: [number, number]): void
  toggleWindow(windowId: string): void
  toggleShade(windowId: string): void
  /** Shows text in the main window's song display in place of the title; null puts the title back. */
  setMessage(message: string | null): void
  /** Selects one playlist row, by position, as a click on it does. */
  selectTrack(index: number): void
  /** Adds one playlist row to the selection or takes it out, as a Ctrl-click does. */
  toggleTrack(index: number): void
}

/** Webamp's store accepts these actions but its public types do not list them. */
export function webampActions(webamp: { store: { dispatch: unknown } }): WebampActions {
  const dispatch = webamp.store.dispatch as (action: unknown) => void
  return {
    loadDefaultSkin: () => dispatch({ type: LOAD_DEFAULT_SKIN }),
    clearFocus: () => dispatch({ type: 'SET_FOCUSED_WINDOW', window: null }),
    scrollPlaylist: (position) => dispatch({ type: 'SET_PLAYLIST_SCROLL_POSITION', position }),
    moveWindows: (positions) =>
      dispatch({ type: 'UPDATE_WINDOW_POSITIONS', positions, absolute: true }),
    resizeWindow: (windowId, size) => dispatch({ type: 'WINDOW_SIZE_CHANGED', windowId, size }),
    toggleWindow: (windowId) => dispatch({ type: 'TOGGLE_WINDOW', windowId }),
    toggleShade: (windowId) => dispatch({ type: 'TOGGLE_WINDOW_SHADE_MODE', windowId }),
    setMessage: (message) =>
      dispatch(
        message === null ? { type: 'UNSET_USER_MESSAGE' } : { type: 'SET_USER_MESSAGE', message }
      ),
    selectTrack: (index) => dispatch({ type: 'CLICKED_TRACK', index }),
    toggleTrack: (index) => dispatch({ type: 'CTRL_CLICKED_TRACK', index })
  }
}

// ---------- DOM ----------

/** The element Webamp renders into; the Media Library mounts inside it. */
export const ROOT_ID = 'webamp'
export const MAIN_WINDOW_ID = 'main-window'
export const MENU_HOST_ID = 'webamp-context-menu'

/** Every Webamp window. */
export const WINDOW_SELECTOR = `#${ROOT_ID} .window`
/** Webamp's windows plus our own (Media Library, Album Art, Lyrics). */
export const ALL_WINDOWS_SELECTOR = `${WINDOW_SELECTOR}, .sk-window`
/** An open context menu, including its submenus. */
export const MENU_SELECTOR = `#${MENU_HOST_ID} .context-menu`
/** The list element of an open context menu, where items can be added. */
export const MENU_LIST_SELECTOR = `#${MENU_HOST_ID} ul.context-menu`
/** A row of the playlist window (its title and its length are separate cells). */
export const TRACK_CELL_SELECTOR = '#playlist-window .track-cell'
/** The column of titles, each starting with the row's number in the playlist ("3. Artist - Title"). */
export const TRACK_TITLES_SELECTOR = '.playlist-track-titles'
/** The corner grips that resize the playlist and Milkdrop. */
export const RESIZE_SELECTOR = '#playlist-resize-target, #gen-resize-target'
/** Webamp starts a drag only from an element with this class. */
export const DRAGGABLE_CLASS = 'draggable'
/** Label of the menu item our own window items are listed after. */
export const MILKDROP_MENU_LABEL = 'Milkdrop'

const MILKDROP_KEY = 'milkdrop'

/** The element of a Webamp window, by its store id. Milkdrop's has no DOM id. */
export function windowElement(key: string): Element | null {
  return (
    document.getElementById(`${key}-window`) ??
    (key === MILKDROP_KEY ? document.querySelector(`${WINDOW_SELECTOR}:not([id])`) : null)
  )
}

/** The store id of a Webamp window element. */
export function windowKey(el: Element): string {
  return el.id ? el.id.replace(/-window$/, '') : MILKDROP_KEY
}
