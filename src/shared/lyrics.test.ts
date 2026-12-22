import { describe, expect, it } from 'vitest'
import { activeLine, pickLyrics } from './lyrics'

describe('pickLyrics', () => {
  const plain = { synced: false, line: [{ value: 'la' }] }
  const synced = { synced: true, offset: 100, line: [{ start: 1000, value: 'la' }] }

  it('prefers synced lyrics and applies the offset', () => {
    expect(pickLyrics([plain, synced])).toEqual({
      synced: true,
      lines: [{ start: 1100, value: 'la' }]
    })
  })
  it('uses plain lyrics when nothing is synced', () => {
    expect(pickLyrics([plain])).toEqual({ synced: false, lines: [{ value: 'la' }] })
  })
  it('returns null for no or empty lyrics', () => {
    expect(pickLyrics(undefined)).toBeNull()
    expect(pickLyrics([{ synced: false, line: [{ value: ' ' }] }])).toBeNull()
  })
})

describe('activeLine', () => {
  const lines = [0, 1000, 2500].map((start) => ({ start, value: 'x' }))
  it('finds the line at a time', () => {
    expect(activeLine(lines, 0)).toBe(0)
    expect(activeLine(lines, 999)).toBe(0)
    expect(activeLine(lines, 1000)).toBe(1)
    expect(activeLine(lines, 99999)).toBe(2)
  })
  it('is -1 before the first line', () => {
    expect(activeLine([{ start: 500, value: 'x' }], 100)).toBe(-1)
  })
})
