import { useRef } from 'react'

/** Every keyboard-navigable area of the Media Library carries this class, in tab order. */
export const FOCUS_CLASS = 'ml-focus'

/** Moves focus to the previous / next pane (tree → filter panes → track list). */
export function moveFocus(from: Element, dir: 1 | -1): void {
  const panes = [...document.querySelectorAll<HTMLElement>(`#ml-window .${FOCUS_CLASS}`)].filter(
    (el) => el.offsetParent !== null
  )
  const i = panes.indexOf(from as HTMLElement)
  panes[i + dir]?.focus()
}

/** Rows that fit in the visible part of a list, for Page Up / Page Down. */
export function pageSize(el: HTMLElement, rowHeight: number): number {
  return Math.max(1, Math.floor(el.clientHeight / rowHeight) - 2)
}

/**
 * Up / Down / Page Up / Page Down / Home / End for a list with `count` rows.
 * Returns the new index, or null when the key is not a movement key.
 */
export function navigate(key: string, current: number, count: number, page: number): number | null {
  if (!count) return null
  const clamp = (n: number): number => Math.max(0, Math.min(count - 1, n))
  switch (key) {
    case 'ArrowDown':
      return clamp(current + 1)
    case 'ArrowUp':
      return clamp(current < 0 ? 0 : current - 1)
    case 'PageDown':
      return clamp(current + page)
    case 'PageUp':
      return clamp(current - page)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * Type-ahead find, like Explorer and Winamp lists: typing letters quickly jumps
 * to the next row whose text starts with them.
 */
export function useTypeAhead(): (
  e: React.KeyboardEvent,
  texts: () => string[],
  from: number
) => number | null {
  const buffer = useRef({ text: '', at: 0 })
  return (e, texts, from) => {
    // Space is play/pause, not part of a search.
    if (e.key.length !== 1 || e.key === ' ' || e.metaKey || e.ctrlKey || e.altKey) return null
    const now = Date.now()
    const b = buffer.current
    b.text = now - b.at > 800 ? e.key : b.text + e.key
    b.at = now
    const needle = b.text.toLowerCase()
    const list = texts()
    // A repeated single letter cycles through matches; a longer prefix refines in place.
    const start = b.text.length === 1 ? from + 1 : Math.max(0, from)
    for (let k = 0; k < list.length; k++) {
      const i = (start + k) % list.length
      if (list[i]!.toLowerCase().startsWith(needle)) return i
    }
    return null
  }
}
