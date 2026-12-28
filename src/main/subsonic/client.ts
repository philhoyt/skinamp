import { createHash, randomBytes } from 'node:crypto'
import type {
  AlbumListType,
  AlbumWithSongs,
  Album,
  ArtistIndex,
  ArtistWithAlbums,
  Genre,
  Playlist,
  PlaylistWithSongs,
  SearchResult3,
  Song,
  Starred2,
  SubsonicEnvelope,
  StructuredLyrics
} from '@shared/subsonic-types'

export const API_VERSION = '1.16.1'
export const CLIENT_NAME = 'Skinamp'

export interface ServerCredentials {
  serverUrl: string
  username: string
  password: string
}

type Param = string | number | boolean | undefined | Array<string | number>
export type Params = Record<string, Param>

/** How long a single API request may take before it fails. */
export const REQUEST_TIMEOUT_MS = 15_000
/** The most songs getSongsByGenre returns in one request (Subsonic API limit). */
export const GENRE_PAGE_SIZE = 500

export class SubsonicApiError extends Error {
  constructor(
    message: string,
    readonly code: number
  ) {
    super(message)
    this.name = 'SubsonicApiError'
  }
}

export function normalizeServerUrl(url: string): string {
  let u = url.trim()
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`
  return u.replace(/\/+$/, '')
}

export function authParams(username: string, password: string, salt?: string): URLSearchParams {
  const s = salt ?? randomBytes(8).toString('hex')
  const t = createHash('md5')
    .update(password + s)
    .digest('hex')
  return new URLSearchParams({ u: username, t, s, v: API_VERSION, c: CLIENT_NAME, f: 'json' })
}

export class SubsonicClient {
  private readonly base: string

  constructor(
    private readonly creds: ServerCredentials,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    this.base = normalizeServerUrl(creds.serverUrl)
  }

  get serverUrl(): string {
    return this.base
  }

  /** Builds an authenticated URL for any endpoint (used for stream/cover/download). */
  buildUrl(endpoint: string, params: Params = {}): string {
    const qs = authParams(this.creds.username, this.creds.password)
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue
      if (Array.isArray(value)) value.forEach((v) => qs.append(key, String(v)))
      else qs.set(key, String(value))
    }
    return `${this.base}/rest/${endpoint}?${qs.toString()}`
  }

  async request<T = Record<string, unknown>>(endpoint: string, params: Params = {}): Promise<T> {
    // The timeout covers reading the body too: a server can stall mid-response.
    const abort = new AbortController()
    const { signal } = abort
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS)
    let body: SubsonicEnvelope
    try {
      const res = await this.fetchImpl(this.buildUrl(endpoint, params), { signal })
      if (!res.ok) throw new SubsonicApiError(`HTTP ${res.status} from ${endpoint}`, res.status)
      body = (await res.json()) as SubsonicEnvelope
    } catch (err) {
      if (signal.aborted) {
        throw new SubsonicApiError(
          `Couldn't reach Navidrome: no answer after ${REQUEST_TIMEOUT_MS / 1000} seconds`,
          -1
        )
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
    const inner = body['subsonic-response']
    if (!inner) throw new SubsonicApiError('Not a Subsonic server response', -1)
    if (inner.status !== 'ok') {
      throw new SubsonicApiError(
        inner.error?.message ?? 'Unknown server error',
        inner.error?.code ?? 0
      )
    }
    return inner as T
  }

  async ping(): Promise<{ serverVersion?: string; type?: string }> {
    return this.request('ping')
  }

  async getArtists(): Promise<ArtistIndex[]> {
    const r = await this.request<{ artists?: { index?: ArtistIndex[] } }>('getArtists')
    return r.artists?.index ?? []
  }

  async getArtist(id: string): Promise<ArtistWithAlbums> {
    const r = await this.request<{ artist: ArtistWithAlbums }>('getArtist', { id })
    return r.artist
  }

  async getAlbum(id: string): Promise<AlbumWithSongs> {
    const r = await this.request<{ album: AlbumWithSongs }>('getAlbum', { id })
    return r.album
  }

  async getAlbumList2(
    type: AlbumListType,
    size = 60,
    offset = 0,
    genre?: string
  ): Promise<Album[]> {
    const r = await this.request<{ albumList2?: { album?: Album[] } }>('getAlbumList2', {
      type: genre ? 'byGenre' : type,
      size,
      offset,
      genre
    })
    return r.albumList2?.album ?? []
  }

  async getGenres(): Promise<Genre[]> {
    const r = await this.request<{ genres?: { genre?: Genre[] } }>('getGenres')
    return r.genres?.genre ?? []
  }

  async getSongsByGenre(genre: string, count = 200, offset = 0): Promise<Song[]> {
    const r = await this.request<{ songsByGenre?: { song?: Song[] } }>('getSongsByGenre', {
      genre,
      count,
      offset
    })
    return r.songsByGenre?.song ?? []
  }

  /** Every song in a genre. The server caps one request at 500, so this pages through. */
  async getAllSongsByGenre(genre: string): Promise<Song[]> {
    const all: Song[] = []
    const seen = new Set<string>()
    for (;;) {
      const page = await this.getSongsByGenre(genre, GENRE_PAGE_SIZE, all.length)
      // A server that ignores the offset would send the same page forever.
      const fresh = page.filter((s) => !seen.has(s.id))
      for (const s of fresh) seen.add(s.id)
      all.push(...fresh)
      if (page.length < GENRE_PAGE_SIZE || !fresh.length) return all
    }
  }

  async getRandomSongs(size = 50, genre?: string): Promise<Song[]> {
    const r = await this.request<{ randomSongs?: { song?: Song[] } }>('getRandomSongs', {
      size,
      genre
    })
    return r.randomSongs?.song ?? []
  }

  async getSong(id: string): Promise<Song> {
    const r = await this.request<{ song: Song }>('getSong', { id })
    return r.song
  }

  async search3(query: string, count = 30): Promise<SearchResult3> {
    const r = await this.request<{ searchResult3?: SearchResult3 }>('search3', {
      query,
      artistCount: count,
      albumCount: count,
      songCount: count * 2
    })
    return r.searchResult3 ?? {}
  }

  async getStarred2(): Promise<Starred2> {
    const r = await this.request<{ starred2?: Starred2 }>('getStarred2')
    return r.starred2 ?? {}
  }

  /** Lyrics from the server's own tags and .lrc files (OpenSubsonic). */
  async getLyrics(id: string): Promise<StructuredLyrics[]> {
    const r = await this.request<{ lyricsList?: { structuredLyrics?: StructuredLyrics[] } }>(
      'getLyricsBySongId',
      { id }
    )
    return r.lyricsList?.structuredLyrics ?? []
  }

  async getPlaylists(): Promise<Playlist[]> {
    const r = await this.request<{ playlists?: { playlist?: Playlist[] } }>('getPlaylists')
    return r.playlists?.playlist ?? []
  }

  async getPlaylist(id: string): Promise<PlaylistWithSongs> {
    const r = await this.request<{ playlist: PlaylistWithSongs }>('getPlaylist', { id })
    return r.playlist
  }

  async createPlaylist(name: string, songIds: string[] = []): Promise<PlaylistWithSongs> {
    const r = await this.request<{ playlist: PlaylistWithSongs }>('createPlaylist', {
      name,
      songId: songIds
    })
    return r.playlist
  }

  async updatePlaylist(
    playlistId: string,
    changes: {
      name?: string
      comment?: string
      public?: boolean
      songIdToAdd?: string[]
      songIndexToRemove?: number[]
    }
  ): Promise<void> {
    await this.request('updatePlaylist', { playlistId, ...changes })
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.request('deletePlaylist', { id })
  }

  async star(ids: { id?: string; albumId?: string; artistId?: string }): Promise<void> {
    await this.request('star', ids)
  }

  async unstar(ids: { id?: string; albumId?: string; artistId?: string }): Promise<void> {
    await this.request('unstar', ids)
  }

  async setRating(id: string, rating: number): Promise<void> {
    await this.request('setRating', { id, rating: Math.max(0, Math.min(5, Math.round(rating))) })
  }

  async scrobble(id: string, submission: boolean, time?: number): Promise<void> {
    await this.request('scrobble', { id, submission, time })
  }
}
