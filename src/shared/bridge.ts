import type {
  ApiMethod,
  DownloadEntry,
  LoginRequest,
  NowPlaying,
  PlayerCommand,
  SessionInfo,
  Settings,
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

export interface SavedLibraryWindow {
  x: number
  y: number
  width: number
  height: number
  open: boolean
}

export interface PersistedPlayerState {
  queue: Song[]
  index: number
  windows?: Record<string, SavedWindow>
  library?: SavedLibraryWindow
  albumArt?: SavedLibraryWindow
  lyrics?: SavedLibraryWindow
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
    onCommand(cb: (cmd: PlayerCommand) => void): Unsubscribe
    init(): Promise<PlayerInit>
    ready(): Promise<void>
    persist(state: PersistedPlayerState & { volume?: number }): Promise<void>
    reportNowPlaying(np: NowPlaying): Promise<void>
    scrobble(id: string, time: number): Promise<void>
    reportDefaultSkin(): Promise<void>
    /** Window-relative areas covered by Winamp windows; clicks elsewhere pass through. */
    setHitRects(rects: { x: number; y: number; width: number; height: number }[]): Promise<void>
    hide(): Promise<void>
    minimize(): Promise<void>
    /** Shrink/move the native window: its origin moves by (dx, dy). */
    fit(dx: number, dy: number, width: number, height: number): Promise<void>
    /** Grow to the display's work area; resolves to the old origin's offset inside it. */
    expand(): Promise<{ x: number; y: number }>
    dragStart(): Promise<void>
    dragEnd(): Promise<void>
  }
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
  /** Diagnostics log (Help › Show Diagnostics Log). */
  log(area: string, message: string): Promise<void>
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    onChange(cb: (s: Settings) => void): Unsubscribe
  }
}
