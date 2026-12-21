import { describe, expect, it } from 'vitest'
import { ScrobbleTracker, scrobbleThreshold } from './scrobble'

describe('scrobbleThreshold', () => {
  it('uses half the duration for short tracks', () => expect(scrobbleThreshold(200)).toBe(100))
  it('caps at 4 minutes', () => expect(scrobbleThreshold(1200)).toBe(240))
  it('skips tracks under 30 seconds', () => expect(scrobbleThreshold(20)).toBeNull())
  it('falls back to 4 minutes when duration is unknown', () =>
    expect(scrobbleThreshold(undefined)).toBe(240))
})

describe('ScrobbleTracker', () => {
  it('fires once after enough listening', () => {
    const t = new ScrobbleTracker()
    t.start('a', 100)
    for (let i = 0; i < 49; i++) expect(t.tick(1)).toBeNull()
    expect(t.tick(1)).toBe('a')
    expect(t.tick(1)).toBeNull()
  })
  it('resets on a new track', () => {
    const t = new ScrobbleTracker()
    t.start('a', 100)
    t.tick(40)
    t.start('b', 100)
    expect(t.tick(40)).toBeNull()
    expect(t.tick(10)).toBe('b')
  })
})
