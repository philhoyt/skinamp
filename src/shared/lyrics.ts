import type { LyricLine, StructuredLyrics } from './subsonic-types'

export interface Lyrics {
  synced: boolean
  lines: LyricLine[]
}

/** Picks one set from the server's list: synced before plain, empty sets skipped. */
export function pickLyrics(list: StructuredLyrics[] | undefined): Lyrics | null {
  const usable = (list ?? []).filter((l) => l.line?.some((x) => x.value.trim()))
  const best = usable.find((l) => l.synced) ?? usable[0]
  if (!best?.line) return null
  const offset = best.offset ?? 0
  const synced = best.synced && best.line.every((l) => typeof l.start === 'number')
  return {
    synced,
    lines: best.line.map((l) =>
      synced ? { start: (l.start ?? 0) + offset, value: l.value } : { value: l.value }
    )
  }
}

/** Index of the line being sung at `ms`, or -1 before the first line. */
export function activeLine(lines: LyricLine[], ms: number): number {
  let lo = 0
  let hi = lines.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if ((lines[mid]?.start ?? 0) <= ms) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}
