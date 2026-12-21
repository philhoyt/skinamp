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
  Starred2
} from '@shared/subsonic-types'

const call = window.skinamp.api.call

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
  getRandomSongs: (size = 50, genre?: string) => call<Song[]>('getRandomSongs', size, genre),
  search3: (query: string, count = 30) => call<SearchResult3>('search3', query, count),
  getStarred2: () => call<Starred2>('getStarred2'),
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

export const player = {
  play: (songs: Song[], startIndex = 0) =>
    window.skinamp.player.command({ type: 'play', songs, startIndex }),
  enqueue: (songs: Song[]) => window.skinamp.player.command({ type: 'enqueue', songs }),
  transport: (action: 'playPause' | 'next' | 'previous' | 'stop') =>
    window.skinamp.player.command({ type: 'transport', action })
}

/** Electron prefixes IPC errors with "Error invoking remote method ...: Error: ". */
export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}
