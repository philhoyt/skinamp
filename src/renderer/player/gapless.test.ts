import { describe, expect, it } from 'vitest'
import { nextUrl, type PlaylistSnapshot } from './gapless'

const playlist = (patch: Partial<PlaylistSnapshot>): PlaylistSnapshot => ({
  trackOrder: [10, 11, 12],
  currentTrack: 10,
  shuffle: false,
  repeat: false,
  urlOf: (id) => `navi://stream/s${id}`,
  ...patch
})

describe('nextUrl', () => {
  it('is the following track', () => {
    expect(nextUrl(playlist({}))).toBe('navi://stream/s11')
  })
  it('is null after the last track, unless repeat wraps', () => {
    expect(nextUrl(playlist({ currentTrack: 12 }))).toBeNull()
    expect(nextUrl(playlist({ currentTrack: 12, repeat: true }))).toBe('navi://stream/s10')
  })
  it('is null with shuffle, where the next track is random', () => {
    expect(nextUrl(playlist({ shuffle: true }))).toBeNull()
  })
  it('is null for a single repeating track and with nothing loaded', () => {
    expect(nextUrl(playlist({ trackOrder: [10], repeat: true }))).toBeNull()
    expect(nextUrl(playlist({ currentTrack: null }))).toBeNull()
  })
})
