import { useEffect, useState, type ReactNode } from 'react'
import type { SessionInfo } from '@shared/ipc'
import { ContextMenuProvider } from './components/ContextMenu'
import { Layout } from './components/Layout'
import { PlaylistPickerProvider } from './components/PlaylistPicker'
import { AppProvider, useApp, type Route } from './state'
import { AlbumView } from './views/Album'
import { AlbumsView } from './views/Albums'
import { ArtistView } from './views/Artist'
import { ArtistsView } from './views/Artists'
import { DownloadsView } from './views/Downloads'
import { GenreView, GenresView } from './views/Genres'
import { LoginView } from './views/Login'
import { PlaylistView, PlaylistsView } from './views/Playlists'
import { RandomView } from './views/Random'
import { SearchView } from './views/Search'
import { SettingsView } from './views/Settings'
import { SkinsView } from './views/Skins'
import { StarredView } from './views/Starred'

const OFFLINE_ROUTES = new Set<Route['name']>(['downloads', 'skins', 'settings'])

function CurrentView({ session }: { session: SessionInfo }): ReactNode {
  const { route, settings } = useApp()
  if (settings.offlineMode && !OFFLINE_ROUTES.has(route.name)) return <DownloadsView />
  switch (route.name) {
    case 'albums':
      return <AlbumsView />
    case 'album':
      return <AlbumView key={route.id} id={route.id} />
    case 'artists':
      return <ArtistsView />
    case 'artist':
      return <ArtistView key={route.id} id={route.id} />
    case 'genres':
      return <GenresView />
    case 'genre':
      return <GenreView key={route.genre} genre={route.genre} />
    case 'search':
      return <SearchView query={route.query} />
    case 'starred':
      return <StarredView />
    case 'playlists':
      return <PlaylistsView />
    case 'playlist':
      return <PlaylistView key={route.id} id={route.id} />
    case 'random':
      return <RandomView />
    case 'downloads':
      return <DownloadsView />
    case 'skins':
      return <SkinsView />
    case 'settings':
      return <SettingsView session={session} />
  }
}

function Shell(): ReactNode {
  const { settings, updateSettings, downloads } = useApp()
  const [session, setSession] = useState<SessionInfo | null>(null)

  useEffect(() => {
    void window.skinamp.session.get().then(setSession)
    return window.skinamp.session.onChange(setSession)
  }, [])

  if (!session) return null
  if (!session.loggedIn && !settings.offlineMode) {
    return (
      <>
        <LoginView session={session} onLogin={setSession} />
        {downloads.size > 0 && (
          <button
            className="offline-link"
            onClick={() => void updateSettings({ offlineMode: true })}
          >
            Play downloaded music offline ›
          </button>
        )}
      </>
    )
  }
  return (
    <Layout>
      <CurrentView session={session} />
    </Layout>
  )
}

export function App(): ReactNode {
  return (
    <AppProvider>
      <ContextMenuProvider>
        <PlaylistPickerProvider>
          <Shell />
        </PlaylistPickerProvider>
      </ContextMenuProvider>
    </AppProvider>
  )
}
