import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { DEFAULT_SETTINGS, type DownloadEntry, type SessionInfo, type Settings } from '@shared/ipc'
import type { PlayerController } from '../webamp-host'

interface LibraryContextValue {
  player: PlayerController
  session: SessionInfo | null
  setSession: (s: SessionInfo) => void
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  downloads: Map<string, DownloadEntry>
  /** Bumped when playlists change so the tree reloads them. */
  playlistsVersion: number
  playlistsChanged: () => void
  /** Bumped when favorites change outside the list showing them, so it reloads. */
  favoritesVersion: number
  favoritesChanged: () => void
  /**
   * Stars and ratings set in this session, by song id. They win over what a
   * list or the play queue loaded earlier, so every window shows the change.
   */
  starred: Record<string, boolean>
  ratings: Record<string, number>
  markStarred: (ids: string[], on: boolean) => void
  markRated: (ids: string[], rating: number) => void
  status: string | null
  flash: (msg: string) => void
}

const Ctx = createContext<LibraryContextValue | null>(null)

export function useLibrary(): LibraryContextValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useLibrary outside LibraryProvider')
  return v
}

export function LibraryProvider({
  player,
  children
}: {
  player: PlayerController
  children: ReactNode
}): ReactNode {
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [downloadList, setDownloadList] = useState<DownloadEntry[]>([])
  const [playlistsVersion, setPlaylistsVersion] = useState(0)
  const [favoritesVersion, setFavoritesVersion] = useState(0)
  const [starred, setStarred] = useState<Record<string, boolean>>({})
  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    const b = window.skinamp
    void b.session.get().then(setSession)
    void b.settings.get().then(setSettings)
    void b.downloads.list().then(setDownloadList)
    const offs = [
      b.session.onChange(setSession),
      b.settings.onChange(setSettings),
      b.downloads.onChange(setDownloadList)
    ]
    return () => offs.forEach((off) => off())
  }, [])

  // Stars and ratings belong to the account that set them.
  const account = `${session?.serverUrl ?? ''}|${session?.username ?? ''}`
  useEffect(() => {
    setStarred({})
    setRatings({})
  }, [account])

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await window.skinamp.settings.set(patch))
  }, [])

  const flash = useCallback((msg: string) => {
    setStatus(msg)
    window.setTimeout(() => setStatus((m) => (m === msg ? null : m)), 3000)
  }, [])

  const downloads = useMemo(() => new Map(downloadList.map((d) => [d.songId, d])), [downloadList])

  const value: LibraryContextValue = {
    player,
    session,
    setSession,
    settings,
    updateSettings,
    downloads,
    playlistsVersion,
    playlistsChanged: useCallback(() => setPlaylistsVersion((v) => v + 1), []),
    favoritesVersion,
    favoritesChanged: useCallback(() => setFavoritesVersion((v) => v + 1), []),
    starred,
    ratings,
    markStarred: useCallback(
      (ids: string[], on: boolean) =>
        setStarred((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, on])) })),
      []
    ),
    markRated: useCallback(
      (ids: string[], rating: number) =>
        setRatings((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, rating])) })),
      []
    ),
    status,
    flash
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
