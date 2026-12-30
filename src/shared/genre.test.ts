import { describe, expect, it, vi } from 'vitest'
import { songsOfGenre, type GenreSource } from './genre'
import type { Album, Song } from './subsonic-types'

const song = (id: string, albumId?: string): Song => ({ id, title: id, albumId })
const album = (id: string): Album => ({ id, name: id })

/** One page of `items`, then nothing. */
const paged =
  <T>(items: T[]) =>
  async (count: number, offset: number): Promise<T[]> =>
    items.slice(offset, offset + count)

function source(parts: { songs?: Song[]; albums?: Record<string, Song[]> }): GenreSource {
  const albums = parts.albums ?? {}
  return {
    songs: vi.fn(paged(parts.songs ?? [])),
    albums: vi.fn(paged(Object.keys(albums).map(album))),
    albumSongs: vi.fn(async (id: string) => albums[id] ?? [])
  }
}

describe('songsOfGenre', () => {
  it('opens no album when every album of the genre has a tagged song', async () => {
    const src = source({
      songs: [song('a', 'al1'), song('b', 'al1')],
      albums: { al1: [song('a', 'al1'), song('b', 'al1'), song('other', 'al1')] }
    })
    const result = await songsOfGenre(src)
    expect(result.songs.map((s) => s.id)).toEqual(['a', 'b'])
    expect(result).toMatchObject({ viaAlbums: 0, added: 0 })
    expect(src.albumSongs).not.toHaveBeenCalled()
  })

  it('reads the albums of a genre that no song is tagged with', async () => {
    const src = source({ albums: { al1: [song('a'), song('b')], al2: [song('c')] } })
    const result = await songsOfGenre(src)
    expect(result.songs.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(result).toMatchObject({ viaAlbums: 2, added: 3 })
  })

  it('adds album-tagged albums after the tagged songs of a mixed genre', async () => {
    const src = source({
      songs: [song('a', 'al1')],
      albums: { al1: [song('a', 'al1')], al2: [song('b', 'al2'), song('c', 'al2')] }
    })
    const result = await songsOfGenre(src)
    expect(result.songs.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(result).toMatchObject({ viaAlbums: 1, added: 2 })
    expect(src.albumSongs).toHaveBeenCalledExactlyOnceWith('al2')
  })

  it('keeps tagged songs that are on no album', async () => {
    const src = source({ songs: [song('loose')], albums: { al1: [song('x', 'al1')] } })
    expect((await songsOfGenre(src)).songs.map((s) => s.id)).toEqual(['loose', 'x'])
  })

  it('keeps album order and lists a shared song once, across many albums', async () => {
    const albums: Record<string, Song[]> = {}
    for (let i = 0; i < 20; i++) albums[`al${i}`] = [song(`s${i}`), song('shared')]
    const result = await songsOfGenre(source({ albums }))
    expect(result.songs.map((s) => s.id)).toEqual([
      's0',
      'shared',
      ...Array.from({ length: 19 }, (_, i) => `s${i + 1}`)
    ])
  })

  it('is empty when the genre has neither songs nor albums', async () => {
    expect(await songsOfGenre(source({}))).toEqual({ songs: [], viaAlbums: 0, added: 0 })
  })

  it('fails when an album cannot be read, instead of showing a partial genre', async () => {
    const src = source({ albums: { al1: [song('a')] } })
    src.albumSongs = vi.fn().mockRejectedValue(new Error('boom'))
    await expect(songsOfGenre(src)).rejects.toThrow('boom')
  })
})
