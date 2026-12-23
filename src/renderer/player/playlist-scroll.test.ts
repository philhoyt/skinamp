import { describe, expect, it } from 'vitest'
import { scrollPositionFor, visibleRows } from './playlist-scroll'

describe('visibleRows', () => {
  it('matches Webamp at the default and a taller size', () => {
    expect(visibleRows(0)).toBe(4)
    expect(visibleRows(4)).toBe(13)
  })
})

describe('scrollPositionFor', () => {
  it('leaves the list alone when the row already shows', () => {
    expect(scrollPositionFor(2, 100, 4, 0)).toBeNull()
    expect(scrollPositionFor(3, 3, 4, 0)).toBeNull()
  })

  it('puts a far row in the middle of the list', () => {
    // 100 tracks, 5 rows: overflow 95, row 50 wants first row 48.
    const position = scrollPositionFor(50, 100, 5, 0)
    expect(Math.round((position! / 100) * 95)).toBe(48)
  })

  it('stops at the ends of the list', () => {
    expect(scrollPositionFor(99, 100, 5, 0)).toBe(100)
    expect(scrollPositionFor(0, 100, 5, 100)).toBe(0)
  })
})
