// Webamp 2.3.1 keeps the playlist scroll as a 0-100 position and derives the
// first visible row from it: round(position / 100 * overflow). These helpers
// mirror that math so the playlist can follow the playing track.

const BASE_HEIGHT = 58
const SEGMENT_HEIGHT = 29
const TRACK_HEIGHT = 13

/** Rows the playlist shows at a given height in resize segments. */
export function visibleRows(heightSegments: number): number {
  return Math.floor((BASE_HEIGHT + SEGMENT_HEIGHT * heightSegments) / TRACK_HEIGHT)
}

/**
 * The scroll position (0-100) that brings row `index` into view, or null when
 * the row already shows. The row lands in the middle of the list.
 */
export function scrollPositionFor(
  index: number,
  trackCount: number,
  rows: number,
  position: number
): number | null {
  const overflow = Math.max(0, trackCount - rows)
  if (index < 0 || overflow === 0) return null
  const first = Math.round((position / 100) * overflow)
  if (index >= first && index < first + rows) return null
  const target = Math.min(overflow, Math.max(0, index - Math.floor((rows - 1) / 2)))
  return (target / overflow) * 100
}
