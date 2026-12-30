import { describe, expect, it } from 'vitest'
import { genreCounts, genreScope, rememberGenreCount } from './genreCounts'

describe('genre counts', () => {
  it('keeps a count for later readers of the same login', () => {
    rememberGenreCount('a@one', 'Rock', 142)
    expect(genreCounts('a@one').get('Rock')).toBe(142)
  })

  it('returns a new map only when a count changed', () => {
    const first = rememberGenreCount('a@two', 'Rock', 1)
    expect(rememberGenreCount('a@two', 'Rock', 1)).toBe(first)
    expect(rememberGenreCount('a@two', 'Rock', 2)).not.toBe(first)
  })

  it('drops the counts of another login', () => {
    rememberGenreCount('a@three', 'Rock', 5)
    expect(genreCounts('b@three').size).toBe(0)
    expect(genreCounts('a@three').size).toBe(0)
  })

  it('has no count for a genre named like a built-in property', () => {
    const known = rememberGenreCount('a@four', 'Rock', 5)
    expect(known.get('constructor')).toBeUndefined()
    expect(known.get('toString')).toBeUndefined()
    expect(rememberGenreCount('a@four', 'constructor', 12).get('constructor')).toBe(12)
  })

  it('tells logins apart by user and server', () => {
    expect(genreScope({ serverUrl: 'http://x', username: 'a' })).not.toBe(
      genreScope({ serverUrl: 'http://x', username: 'b' })
    )
    expect(genreScope(null)).toBe('@')
  })
})
