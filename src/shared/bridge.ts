import type {
  ApiMethod,
  DownloadEntry,
  LoginRequest,
  NowPlaying,
  PlayerCommand,
  SessionInfo,
  Settings,
  SkinColors,
  SkinInfo
} from './ipc'
import type { Song } from './subsonic-types'

export interface SavedWindow {
  x: number
  y: number
  open: boolean
  shade?: boolean
  size?: [number, number]
}

export interface PersistedPlayerState {
  queue: Song[]
  index: number
  windows?: Record<string, SavedWindow>
}

export interface PlayerInit {
  skin: SkinInfo
  availableSkins: SkinInfo[]
  volume: number
  state: PersistedPlayerState
}

type Unsubscribe = () => void

/** API exposed on `window.skinamp` by the preload script. */
export interface SkinampBridge {
  platform: string
  session: {
    get(): Promise<SessionInfo>
    login(req: LoginRequest): Promise<SessionInfo>
    logout(): Promise<SessionInfo>
    onChange(cb: (s: SessionInfo) => void): Unsubscribe
  }
  api: {
    call<T>(method: ApiMethod, ...args: unknown[]): Promise<T>
  }
  player: {
    command(cmd: PlayerCommand): Promise<void>
    onCommand(cb: (cmd: PlayerCommand) => void): Unsubscribe
    init(): Promise<PlayerInit>
    persist(state: PersistedPlayerState & { volume?: number }): Promise<void>
    reportNowPlaying(np: NowPlaying): Promise<void>
    scrobble(id: string, time: number): Promise<void>
    reportSkinColors(colors: SkinColors): Promise<void>
    reportDefaultSkin(): Promise<void>
    setIgnoreMouse(ignore: boolean): Promise<void>
    hide(): Promise<void>
    minimize(): Promise<void>
    getState(): Promise<{ nowPlaying: NowPlaying; skinColors: SkinColors | null }>
    onNowPlaying(cb: (np: NowPlaying) => void): Unsubscribe
    onSkinColors(cb: (c: SkinColors) => void): Unsubscribe
  }
  library: { show(): Promise<void> }
  skins: {
    list(): Promise<SkinInfo[]>
    importDialog(): Promise<string[]>
    importFiles(files: File[]): Promise<string[]>
    remove(id: string): Promise<SkinInfo[]>
    apply(id: string): Promise<void>
    onChange(cb: (skins: SkinInfo[]) => void): Unsubscribe
  }
  downloads: {
    list(): Promise<DownloadEntry[]>
    add(songs: Song[]): Promise<void>
    remove(ids: string[]): Promise<void>
    clear(): Promise<void>
    usage(): Promise<{ used: number; limit: number }>
    onChange(cb: (list: DownloadEntry[]) => void): Unsubscribe
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    onChange(cb: (s: Settings) => void): Unsubscribe
  }
}
