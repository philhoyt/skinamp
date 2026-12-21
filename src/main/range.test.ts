import { describe, expect, it } from 'vitest'
import { parseRange } from './range'

describe('parseRange', () => {
  it('parses open ranges', () =>
    expect(parseRange('bytes=100-', 1000)).toEqual({ start: 100, end: 999 }))
  it('parses closed ranges', () =>
    expect(parseRange('bytes=0-9', 1000)).toEqual({ start: 0, end: 9 }))
  it('parses suffix ranges', () =>
    expect(parseRange('bytes=-10', 1000)).toEqual({ start: 990, end: 999 }))
  it('clamps the end', () =>
    expect(parseRange('bytes=5-5000', 1000)).toEqual({ start: 5, end: 999 }))
  it('rejects out of bounds', () => expect(parseRange('bytes=1000-', 1000)).toBeNull())
  it('handles missing header', () => expect(parseRange(null, 10)).toBeNull())
})
