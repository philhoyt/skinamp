// Subset of the Subsonic API (v1.16.1) response models that Navidrome returns.

/** OpenSubsonic ReplayGain tags, in dB (gains) and linear scale (peaks). */
export interface ReplayGain {
  trackGain?: number
  albumGain?: number
  trackPeak?: number
  albumPeak?: number
}

export interface Song {
  id: string
  replayGain?: ReplayGain
  parent?: string
  title: string
  album?: string
  albumId?: string
  artist?: string
  artistId?: string
  track?: number
  discNumber?: number
  year?: number
  genre?: string
  coverArt?: string
  size?: number
  contentType?: string
  suffix?: string
  duration?: number
  bitRate?: number
  path?: string
  starred?: string
  userRating?: number
  playCount?: number
}

export interface Album {
  id: string
  name: string
  artist?: string
  artistId?: string
  coverArt?: string
  songCount?: number
  duration?: number
  year?: number
  genre?: string
  starred?: string
  userRating?: number
  playCount?: number
  created?: string
}

export interface AlbumWithSongs extends Album {
  song?: Song[]
}

export interface Artist {
  id: string
  name: string
  coverArt?: string
  albumCount?: number
  starred?: string
  userRating?: number
}

export interface ArtistWithAlbums extends Artist {
  album?: Album[]
}

export interface ArtistIndex {
  name: string
  artist?: Artist[]
}

export interface Genre {
  value: string
  songCount?: number
  albumCount?: number
}

export interface Playlist {
  id: string
  name: string
  comment?: string
  owner?: string
  public?: boolean
  songCount?: number
  duration?: number
  coverArt?: string
  changed?: string
}

export interface PlaylistWithSongs extends Playlist {
  entry?: Song[]
}

export interface SearchResult3 {
  artist?: Artist[]
  album?: Album[]
  song?: Song[]
}

export interface Starred2 {
  artist?: Artist[]
  album?: Album[]
  song?: Song[]
}

export type AlbumListType =
  | 'random'
  | 'newest'
  | 'highest'
  | 'frequent'
  | 'recent'
  | 'alphabeticalByName'
  | 'alphabeticalByArtist'
  | 'starred'

export interface SubsonicError {
  code: number
  message: string
}

/** The envelope every Subsonic JSON response is wrapped in. */
export interface SubsonicEnvelope {
  'subsonic-response': {
    status: 'ok' | 'failed'
    version: string
    type?: string
    serverVersion?: string
    error?: SubsonicError
    [key: string]: unknown
  }
}

/** OpenSubsonic getLyricsBySongId. `start` is in milliseconds, on synced lyrics only. */
export interface LyricLine {
  start?: number
  value: string
}
export interface StructuredLyrics {
  lang?: string
  synced: boolean
  /** Milliseconds to add to every start time. */
  offset?: number
  line?: LyricLine[]
}
