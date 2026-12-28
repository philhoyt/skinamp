import type { Song } from './subsonic-types'

/** Subsonic client methods the renderer may call through IPC. */
export const API_METHODS = [
  'ping',
  'getArtists',
  'getArtist',
  'getAlbum',
  'getAlbumList2',
  'getGenres',
  'getSongsByGenre',
  'getAllSongsByGenre',
  'getRandomSongs',
  'getSong',
  'search3',
  'getStarred2',
  'getLyrics',
  'getPlaylists',
  'getPlaylist',
  'createPlaylist',
  'updatePlaylist',
  'deletePlaylist',
  'star',
  'unstar',
  'setRating'
] as const
export type ApiMethod = (typeof API_METHODS)[number]

export type TransportAction = 'playPause' | 'play' | 'pause' | 'next' | 'previous' | 'stop'

export type PlayerCommand =
  | { type: 'play'; songs: Song[]; startIndex?: number }
  | { type: 'enqueue'; songs: Song[] }
  | { type: 'transport'; action: TransportAction }
  | { type: 'setSkin'; url: string }
  | { type: 'setVolume'; volume: number }
  | { type: 'library'; open?: boolean }

export type PlaybackStatus = 'PLAYING' | 'PAUSED' | 'STOPPED'

export interface NowPlaying {
  song: Song | null
  status: PlaybackStatus
}

export interface SkinInfo {
  /** File name inside the skins folder, or "default" for Webamp's built-in skin. */
  id: string
  name: string
  url: string
}

export type DownloadStatus = 'queued' | 'downloading' | 'done' | 'error'

export interface DownloadEntry {
  songId: string
  song: Song
  status: DownloadStatus
  bytes: number
  totalBytes: number
  file?: string
  error?: string
  lastAccess: number
}

export interface Settings {
  alwaysOnTop: boolean
  notifications: boolean
  offlineMode: boolean
  cacheLimitMB: number
  currentSkin: string
  volume: number
  /** Zoom for the whole player and library: 1, 1.5 or 2. */
  uiScale: number
  /** Evens out loudness with the ReplayGain tags the server sends. */
  replayGain: ReplayGainMode
  /** Streaming bitrate cap in kbps; 0 streams the original file. */
  maxBitrate: number
  /** Screen position of the player window's top-left corner. */
  playerPosition?: { x: number; y: number }
}

export type ReplayGainMode = 'off' | 'track' | 'album'
export const REPLAY_GAIN_MODES: readonly ReplayGainMode[] = ['off', 'track', 'album']
/** Bitrate caps offered in Preferences; 0 is the original file. */
export const MAX_BITRATES = [0, 320, 256, 192, 128, 96] as const

export const DEFAULT_SETTINGS: Settings = {
  replayGain: 'off',
  maxBitrate: 0,
  alwaysOnTop: false,
  uiScale: 1,
  notifications: true,
  offlineMode: false,
  cacheLimitMB: 4096,
  currentSkin: 'default',
  volume: 75
}

export interface SessionInfo {
  loggedIn: boolean
  serverUrl?: string
  username?: string
}

export interface LoginRequest {
  serverUrl: string
  username: string
  password: string
}

/** Custom protocol URLs served by the main process. */
export const naviUrl = {
  stream: (songId: string): string => `navi://stream/${encodeURIComponent(songId)}`,
  cover: (coverId: string, size = 300): string =>
    `navi://cover/${encodeURIComponent(coverId)}?size=${size}`,
  skin: (file: string): string => `navi://skin/${encodeURIComponent(file)}`
}

export function songIdFromUrl(url: string): string | null {
  const m = /^navi:\/\/stream\/([^?#]+)/.exec(url)
  return m?.[1] ? decodeURIComponent(m[1]) : null
}

export const UI_SCALES = [1, 1.5, 2] as const
