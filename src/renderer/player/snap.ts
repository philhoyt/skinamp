/**
 * Winamp window snapping, the same rules Webamp uses for its own windows, so
 * the Media Library and Album Art dock exactly like the EQ and playlist.
 *
 * A window snaps to another one's edge only when the two are within SNAP of
 * each other on the other axis too: a window far above or below doesn't pull
 * on your horizontal position.
 */

export const SNAP = 15

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < SNAP
const overlapX = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.width + SNAP && b.x <= a.x + a.width + SNAP
const overlapY = (a: Box, b: Box): boolean =>
  a.y <= b.y + b.height + SNAP && b.y <= a.y + a.height + SNAP

/** Where `a` snaps to against `b` on each axis, or undefined for no snap. */
function snapPair(a: Box, b: Box): { x?: number; y?: number } {
  let x: number | undefined
  let y: number | undefined
  if (overlapY(a, b)) {
    // Docking side by side first, then lining up edges.
    if (near(a.x, b.x + b.width)) x = b.x + b.width
    else if (near(a.x + a.width, b.x)) x = b.x - a.width
    else if (near(a.x, b.x)) x = b.x
    else if (near(a.x + a.width, b.x + b.width)) x = b.x + b.width - a.width
  }
  if (overlapX(a, b)) {
    if (near(a.y, b.y + b.height)) y = b.y + b.height
    else if (near(a.y + a.height, b.y)) y = b.y - a.height
    else if (near(a.y, b.y)) y = b.y
    else if (near(a.y + a.height, b.y + b.height)) y = b.y + b.height - a.height
  }
  return { x, y }
}

/**
 * Snap `a` to the nearest edges of `others`, then to the edges of `bounds`
 * (the screen) on any axis the windows left free. Returns the new position.
 */
export function snapBox(a: Box, others: Box[], bounds?: { width: number; height: number }): Box {
  let x: number | undefined
  let y: number | undefined
  for (const b of others) {
    const s = snapPair(a, b)
    x ??= s.x
    y ??= s.y
    if (x !== undefined && y !== undefined) break
  }
  if (bounds) {
    if (x === undefined) {
      if (a.x < SNAP) x = 0
      else if (a.x + a.width + SNAP > bounds.width) x = bounds.width - a.width
    }
    if (y === undefined) {
      if (a.y < SNAP) y = 0
      else if (a.y + a.height + SNAP > bounds.height) y = bounds.height - a.height
    }
  }
  return { ...a, x: x ?? a.x, y: y ?? a.y }
}

export function rectToBox(r: DOMRect): Box {
  return { x: r.left, y: r.top, width: r.width, height: r.height }
}
