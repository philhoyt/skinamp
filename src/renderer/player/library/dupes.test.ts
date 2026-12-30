import { describe, expect, it } from 'vitest'
import { duplicateWarning, splitDuplicates, uniqueById } from './dupes'

const song = (id: string): { id: string; title: string } => ({ id, title: `Song ${id}` })

describe('splitDuplicates', () => {
  it('separates songs the list already has', () => {
    const { fresh, dupes } = splitDuplicates([song('a'), song('b'), song('c')], ['b', 'x'])
    expect(fresh.map((s) => s.id)).toEqual(['a', 'c'])
    expect(dupes.map((s) => s.id)).toEqual(['b'])
  })
  it('finds none in an empty list', () => {
    expect(splitDuplicates([song('a')], []).dupes).toEqual([])
  })
})

describe('uniqueById', () => {
  it('keeps the first of each song', () =>
    expect(uniqueById([song('a'), song('b'), song('a')]).map((s) => s.id)).toEqual(['a', 'b']))
})

describe('duplicateWarning', () => {
  it('names a single track', () =>
    expect(duplicateWarning([song('a')], 1, 'Mix')).toBe('“Song a” is already in Mix.'))
  it('counts some of many', () =>
    expect(duplicateWarning([song('a')], 3, 'Mix')).toBe('1 of 3 tracks are already in Mix.'))
  it('says when every track is there', () =>
    expect(duplicateWarning([song('a'), song('b')], 2, 'Mix')).toBe(
      'All 2 tracks are already in Mix.'
    ))
})
