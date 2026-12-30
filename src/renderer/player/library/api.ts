import type { ApiMethod } from '@shared/ipc'
import { songsOfGenre } from '@shared/genre'
import type {
  Album,
  AlbumListType,
  AlbumWithSongs,
  ArtistIndex,
  ArtistWithAlbums,
  Genre,
  Playlist,
  PlaylistWithSongs,
  SearchResult3,
  Song,
  Starred2,
  StructuredLyrics
} from '@shared/subsonic-types'

/** Longer than the main process's own 15 s server timeout, so its message wins. */
const CALL_TIMEOUT_MS = 20_000

/**
 * Calls into the main process. The timeout also catches a main process that is
 * stuck (for example, behind a macOS keychain prompt), so a view never shows
 * Loading forever.
 */
function call<T>(method: ApiMethod, ...args: unknown[]): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Couldn't reach Navidrome: the request timed out")),
      CALL_TIMEOUT_MS
    )
  })
  return Promise.race([window.skinamp.api.call<T>(method, ...args), timeout]).finally(() =>
    clearTimeout(timer)
  )
}

/** Typed wrappers over the Subsonic client running in the main process. */
export const api = {
  getArtists: () => call<ArtistIndex[]>('getArtists'),
  getArtist: (id: string) => call<ArtistWithAlbums>('getArtist', id),
  getAlbum: (id: string) => call<AlbumWithSongs>('getAlbum', id),
  getAlbumList2: (type: AlbumListType, size = 60, offset = 0, genre?: string) =>
    call<Album[]>('getAlbumList2', type, size, offset, genre),
  getGenres: () => call<Genre[]>('getGenres'),
  getSongsByGenre: (genre: string, count = 200, offset = 0) =>
    call<Song[]>('getSongsByGenre', genre, count, offset),
  /**
   * Every song in a genre: one call per page, so each page gets its own timeout.
   * Albums that carry the genre as an album tag only are opened for their songs.
   */
  getAllSongsByGenre: async (genre: string) => {
    const { songs, viaAlbums, added } = await songsOfGenre({
      songs: (count, offset) => call<Song[]>('getSongsByGenre', genre, count, offset),
      albums: (count, offset) => call<Album[]>('getAlbumList2', 'byGenre', count, offset, genre),
      albumSongs: async (id) => (await call<AlbumWithSongs>('getAlbum', id)).song ?? []
    })
    if (viaAlbums) {
      void window.skinamp.log(
        'library',
        `genre "${genre}": read ${added} songs from ${viaAlbums} albums with no tagged song`
      )
    }
    return songs
  },
  getRandomSongs: (size = 50, genre?: string) => call<Song[]>('getRandomSongs', size, genre),
  search3: (query: string, count = 30) => call<SearchResult3>('search3', query, count),
  getStarred2: () => call<Starred2>('getStarred2'),
  getLyrics: (id: string) => call<StructuredLyrics[]>('getLyrics', id),
  getPlaylists: () => call<Playlist[]>('getPlaylists'),
  getPlaylist: (id: string) => call<PlaylistWithSongs>('getPlaylist', id),
  createPlaylist: (name: string, songIds: string[] = []) =>
    call<PlaylistWithSongs>('createPlaylist', name, songIds),
  updatePlaylist: (
    id: string,
    changes: {
      name?: string
      comment?: string
      public?: boolean
      songIdToAdd?: string[]
      songIndexToRemove?: number[]
    }
  ) => call<void>('updatePlaylist', id, changes),
  deletePlaylist: (id: string) => call<void>('deletePlaylist', id),
  star: (ids: { id?: string; albumId?: string; artistId?: string }) => call<void>('star', ids),
  unstar: (ids: { id?: string; albumId?: string; artistId?: string }) => call<void>('unstar', ids),
  setRating: (id: string, rating: number) => call<void>('setRating', id, rating)
}

/** Electron prefixes IPC errors with "Error invoking remote method ...: Error: ". */
export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}
