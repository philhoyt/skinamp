import { useState, type ReactNode } from 'react'
import { player } from '../api'
import { useApp, type Route } from '../state'
import { Cover } from './common'

const NAV: { label: string; route: Route; offline?: boolean }[] = [
  { label: 'Albums', route: { name: 'albums' } },
  { label: 'Artists', route: { name: 'artists' } },
  { label: 'Genres', route: { name: 'genres' } },
  { label: 'Random Mix', route: { name: 'random' } },
  { label: 'Favorites', route: { name: 'starred' } },
  { label: 'Playlists', route: { name: 'playlists' } },
  { label: 'Downloads', route: { name: 'downloads' }, offline: true },
  { label: 'Skins', route: { name: 'skins' }, offline: true },
  { label: 'Settings', route: { name: 'settings' }, offline: true }
]

export function Layout({ children }: { children: ReactNode }): ReactNode {
  const { route, navigate, back, canGoBack, settings, toastMessage } = useApp()
  const [query, setQuery] = useState(route.name === 'search' ? route.query : '')
  const isMac = window.skinamp.platform === 'darwin'

  return (
    <div className={`layout ${isMac ? 'mac' : ''}`}>
      <aside className="sidebar">
        <div className="brand">⚡ Skinamp</div>
        {!settings.offlineMode && (
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim()) navigate({ name: 'search', query: query.trim() })
            }}
          >
            <input
              type="search"
              placeholder="Search…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                if (e.target.value.trim().length > 1)
                  navigate({ name: 'search', query: e.target.value.trim() })
              }}
            />
          </form>
        )}
        <nav>
          {NAV.filter((n) => !settings.offlineMode || n.offline).map((n) => (
            <button
              key={n.label}
              className={
                route.name === n.route.name || route.name === n.route.name.replace(/s$/, '')
                  ? 'active'
                  : ''
              }
              onClick={() => navigate(n.route)}
            >
              {n.label}
            </button>
          ))}
        </nav>
        {settings.offlineMode && <div className="offline-pill">Offline mode</div>}
      </aside>
      <main className="content">
        <div className="toolbar">
          <button className="back" disabled={!canGoBack} onClick={back} title="Back">
            ‹
          </button>
        </div>
        <div className="view">{children}</div>
      </main>
      <NowPlayingBar />
      {toastMessage && <div className="toast">{toastMessage}</div>}
    </div>
  )
}

function NowPlayingBar(): ReactNode {
  const { nowPlaying, navigate } = useApp()
  const s = nowPlaying.song
  return (
    <footer className="now-playing">
      <div className="np-info">
        <Cover id={s?.coverArt} size={80} className="np-cover" />
        <div>
          <div className="np-title">{s ? s.title : 'Nothing playing'}</div>
          {s && (
            <div className="np-sub muted">
              <a onClick={() => s.artistId && navigate({ name: 'artist', id: s.artistId })}>
                {s.artist}
              </a>
              {s.album && (
                <>
                  {' — '}
                  <a onClick={() => s.albumId && navigate({ name: 'album', id: s.albumId })}>
                    {s.album}
                  </a>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="np-controls">
        <button onClick={() => void player.transport('previous')} title="Previous">
          ⏮
        </button>
        <button onClick={() => void player.transport('playPause')} title="Play/Pause">
          {nowPlaying.status === 'PLAYING' ? '⏸' : '▶'}
        </button>
        <button onClick={() => void player.transport('stop')} title="Stop">
          ⏹
        </button>
        <button onClick={() => void player.transport('next')} title="Next">
          ⏭
        </button>
      </div>
    </footer>
  )
}
