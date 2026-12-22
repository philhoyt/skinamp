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
    status,
    flash
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
