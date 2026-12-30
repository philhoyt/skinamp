import { allPages } from './paging'
import type { Album, Song } from './subsonic-types'

/** How many albums are opened at once when a genre has to be read album by album. */
const ALBUMS_AT_ONCE = 6

export interface GenreSource {
  songs: (count: number, offset: number) => Promise<Song[]>
  albums: (count: number, offset: number) => Promise<Album[]>
  albumSongs: (albumId: string) => Promise<Song[]>
}

/**
 * Every song in a genre.
 *
 * Songs are matched by their own tags, so a server finds none on an album that
 * carries the genre only as an album tag. Each album of the genre that has no
 * song in the answer is opened and its songs are added after the tagged ones.
 * `viaAlbums` counts the albums opened and `added` the songs they brought.
 */
export async function songsOfGenre(
  source: GenreSource
): Promise<{ songs: Song[]; viaAlbums: number; added: number }> {
  const songs = await allPages(source.songs)
  const covered = new Set(songs.map((s) => s.albumId))
  const untagged = (await allPages(source.albums)).filter((a) => !covered.has(a.id))

  const seen = new Set(songs.map((s) => s.id))
  const all = [...songs]
  for (let i = 0; i < untagged.length; i += ALBUMS_AT_ONCE) {
    const batch = untagged.slice(i, i + ALBUMS_AT_ONCE)
    const lists = await Promise.all(batch.map((a) => source.albumSongs(a.id)))
    for (const song of lists.flat()) {
      if (seen.has(song.id)) continue
      seen.add(song.id)
      all.push(song)
    }
  }
  return { songs: all, viaAlbums: untagged.length, added: all.length - songs.length }
}
