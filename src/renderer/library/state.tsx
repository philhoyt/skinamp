import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import type { DownloadEntry, NowPlaying, Settings, SkinColors } from '@shared/ipc'
import { DEFAULT_SETTINGS } from '@shared/ipc'

export type Route =
  | { name: 'albums' }
  | { name: 'artists' }
  | { name: 'artist'; id: string }
  | { name: 'album'; id: string }
  | { name: 'genres' }
  | { name: 'genre'; genre: string }
  | { name: 'search'; query: string }
  | { name: 'starred' }
  | { name: 'playlists' }
  | { name: 'playlist'; id: string }
  | { name: 'random' }
  | { name: 'downloads' }
  | { name: 'skins' }
  | { name: 'settings' }

interface AppContextValue {
  route: Route
  navigate: (r: Route) => void
  back: () => void
  canGoBack: boolean
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => Promise<void>
  nowPlaying: NowPlaying
  downloads: Map<string, DownloadEntry>
  toast: (msg: string) => void
  toastMessage: string | null
}

const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp outside AppProvider')
  return ctx
}

/** Maps pledit.txt colors onto CSS variables so the library follows the skin. */
export function applySkinColors(c: SkinColors | null): void {
  const root = document.documentElement.style
  if (!c) return
  root.setProperty('--skin-text', c.normal)
  root.setProperty('--skin-current', c.current)
  root.setProperty('--skin-bg', c.normalbg)
  root.setProperty('--skin-selected', c.selectedbg)
  if (c.font) root.setProperty('--skin-font', `"${c.font}"`)
}

export function AppProvider({ children }: { children: ReactNode }): ReactNode {
  const [stack, setStack] = useState<Route[]>([{ name: 'albums' }])
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [nowPlaying, setNowPlaying] = useState<NowPlaying>({ song: null, status: 'STOPPED' })
  const [downloadList, setDownloadList] = useState<DownloadEntry[]>([])
  const [toastMessage, setToast] = useState<string | null>(null)

  useEffect(() => {
    const b = window.skinamp
    void b.settings.get().then(setSettings)
    void b.downloads.list().then(setDownloadList)
    void b.player.getState().then((s) => {
      setNowPlaying(s.nowPlaying)
      applySkinColors(s.skinColors)
    })
    const offs = [
      b.settings.onChange(setSettings),
      b.downloads.onChange(setDownloadList),
      b.player.onNowPlaying(setNowPlaying),
      b.player.onSkinColors(applySkinColors)
    ]
    return () => offs.forEach((off) => off())
  }, [])

  const navigate = useCallback((r: Route) => setStack((s) => [...s.slice(-30), r]), [])
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), [])
  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings(await window.skinamp.settings.set(patch))
  }, [])

  const toast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((m) => (m === msg ? null : m)), 2500)
  }, [])

  const downloads = useMemo(() => new Map(downloadList.map((d) => [d.songId, d])), [downloadList])

  const value: AppContextValue = {
    route: stack[stack.length - 1]!,
    navigate,
    back,
    canGoBack: stack.length > 1,
    settings,
    updateSettings,
    nowPlaying,
    downloads,
    toast,
    toastMessage
  }
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
