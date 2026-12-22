import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Playlist } from '@shared/subsonic-types'
import { api, errorMessage } from './api'
import { useLibrary } from './context'
import { GenFrame } from './GenFrame'
import { FOCUS_CLASS, moveFocus, navigate, pageSize, useTypeAhead } from './keys'
import { MenuProvider, useMenu } from './Menu'
import { NavContext, type Route } from './nav'
import { PromptProvider, usePrompt } from './Prompt'
import { AlbumListView, GenresView, LibraryView, SearchView } from './views/Browse'
import { DownloadsView, FavoritesView, PlaylistView, RandomView } from './views/Lists'
import { LoginForm, PrefsView, SkinsView } from './views/Prefs'

const MIN = { width: 400, height: 220 }

/** Winamp 5-style Media Library, drawn with the current skin's gen.bmp frame and genex colors. */
export function MediaLibrary(): ReactNode {
  const { player, settings } = useLibrary()
  const rootRef = useRef<HTMLDivElement | null>(null)
  // The player can be scaled up; the library stays at normal size.
  const zoom = 1 / settings.uiScale

  // Keys typed in the library must not trigger Webamp's global hotkeys.
  // This listens on #ml-host, React's root: stopping keys any lower would also
  // hide them from React's own onKeyDown handlers, which run at the root.
  useEffect(() => {
    const el = document.getElementById('ml-host')
    if (!el) return
    const stop = (e: KeyboardEvent): void => {
      e.stopPropagation()
      if (e.type !== 'keydown' || e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        const search = document.getElementById('ml-search') as HTMLInputElement | null
        search?.focus()
        search?.select()
      } else if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTextEntry(e.target)) {
        e.preventDefault()
        player.playPause()
      }
    }
    el.addEventListener('keydown', stop)
    el.addEventListener('keypress', stop)
    return () => {
      el.removeEventListener('keydown', stop)
      el.removeEventListener('keypress', stop)
    }
  }, [player])

  const bounds = useCallback(() => {
    rootRef.current ??= document.getElementById('ml-window') as HTMLDivElement | null
    return rootRef.current?.getBoundingClientRect() ?? null
  }, [])

  return (
    <GenFrame
      id="ml-window"
      title="WINAMP LIBRARY"
      player={player}
      store={player.library}
      zoom={zoom}
      min={MIN}
      contentClassName="ml-content"
    >
      <PromptProvider>
        <MenuProvider bounds={bounds} zoom={zoom}>
          <LibraryBody />
        </MenuProvider>
      </PromptProvider>
    </GenFrame>
  )
}

/** Typing targets keep Space for themselves; buttons too (Space presses them). */
function isTextEntry(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
  )
}

// ---------- body: tree + view ----------

const ALBUM_LISTS = [
  { list: 'newest', label: 'Recently Added' },
  { list: 'recent', label: 'Recently Played' },
  { list: 'frequent', label: 'Most Played' },
  { list: 'highest', label: 'Top Rated' },
  { list: 'random', label: 'Random Albums' }
] as const

const ROUTE_KEY = 'ml-route'

/** The view the library last showed; Audio the first time. */
function loadRoute(): Route {
  try {
    const r = JSON.parse(localStorage.getItem(ROUTE_KEY) ?? 'null') as Route | null
    if (r && typeof r.name === 'string') return r
  } catch {
    // Corrupt value: fall through to the default.
  }
  return { name: 'library' }
}

function saveRoute(r: Route): void {
  // A search needs its query box filled in, so restore its parent view instead.
  localStorage.setItem(ROUTE_KEY, JSON.stringify(r.name === 'search' ? { name: 'library' } : r))
}

function LibraryBody(): ReactNode {
  const { session, settings, playlistsVersion, playlistsChanged, flash, player } = useLibrary()
  const { ask, confirm } = usePrompt()
  const openMenu = useMenu()
  const [route, setRoute] = useState<Route>(loadRoute)
  useEffect(() => saveRoute(route), [route])
  const typeAhead = useTypeAhead()
  const [query, setQuery] = useState('')
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const online = !!session?.loggedIn && !settings.offlineMode

  useEffect(() => {
    if (!online) return
    api.getPlaylists().then(setPlaylists, () => setPlaylists([]))
  }, [online, playlistsVersion])

  // Offline or logged out: only local pages make sense. While the session is
  // still loading (null) we don't know yet, so keep the restored view.
  useEffect(() => {
    if (session && !online && !['downloads', 'skins', 'prefs'].includes(route.name)) {
      setRoute(settings.offlineMode ? { name: 'downloads' } : { name: 'prefs' })
    }
  }, [session, online, route.name, settings.offlineMode])

  const is = (r: Route): boolean => JSON.stringify(r) === JSON.stringify(route)
  const isSelected = (r: Route): boolean => is(r) || (r.name === route.name && r.name === 'library')
  // Filled while rendering the tree, in display order, for keyboard navigation.
  const treeOrder: { label: string; route: Route }[] = []
  const node = (
    label: string,
    r: Route,
    depth = 0,
    extra?: Partial<React.HTMLAttributes<HTMLDivElement>>
  ): ReactNode => {
    treeOrder.push({ label, route: r })
    return (
      <div
        key={label + JSON.stringify(r)}
        className={`ml-tree-item ${isSelected(r) ? 'selected' : ''}`}
        style={{ paddingLeft: 4 + depth * 12 }}
        onMouseDown={() => setRoute(r)}
        {...extra}
      >
        {label}
      </div>
    )
  }

  const onTreeKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const el = e.currentTarget
    const current = treeOrder.findIndex((t) => isSelected(t.route))
    let next = navigate(e.key, current, treeOrder.length, pageSize(el, 20))
    if (next === null) {
      if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault()
        return moveFocus(el, 1)
      }
      next = typeAhead(e, () => treeOrder.map((t) => t.label), current)
      if (next === null) return
    }
    e.preventDefault()
    const item = treeOrder[next]
    if (item) setRoute(item.route)
    el.querySelectorAll('.ml-tree-item')[next]?.scrollIntoView({ block: 'nearest' })
  }

  const newPlaylist = async (): Promise<void> => {
    const name = await ask('New playlist name:')
    if (!name) return
    try {
      const p = await api.createPlaylist(name)
      playlistsChanged()
      setRoute({ name: 'playlist', id: p.id })
    } catch (e) {
      flash(errorMessage(e))
    }
  }

  return (
    <NavContext.Provider value={setRoute}>
      <div className="ml-body">
        <div className={`ml-tree ${FOCUS_CLASS}`} tabIndex={0} onKeyDown={onTreeKey}>
          {online && (
            <>
              <div className="ml-tree-group">Navidrome</div>
              {node('Audio', { name: 'library' }, 1)}
              {route.name === 'search' && node(`Search: ${route.query}`, route, 1)}
              {ALBUM_LISTS.map((a) => node(a.label, { name: 'albums', list: a.list }, 1))}
              {node('Genres', { name: 'genres' }, 1)}
              {node('Favorites', { name: 'favorites' }, 1)}
              {node('Random Mix', { name: 'random' }, 1)}
              <div
                className="ml-tree-group"
                onContextMenu={(e) => {
                  e.preventDefault()
                  openMenu(e, [{ label: 'New playlist…', onClick: () => void newPlaylist() }])
                }}
              >
                Playlists
                <span
                  className="ml-tree-add"
                  title="New playlist"
                  onMouseDown={() => void newPlaylist()}
                >
                  +
                </span>
              </div>
              {playlists.map((p) =>
                node(p.name, { name: 'playlist', id: p.id }, 1, {
                  onDoubleClick: async () => player.play((await api.getPlaylist(p.id)).entry ?? []),
                  onContextMenu: (e) => {
                    e.preventDefault()
                    openMenu(e, [
                      {
                        label: 'Play',
                        onClick: async () => player.play((await api.getPlaylist(p.id)).entry ?? [])
                      },
                      {
                        label: 'Enqueue',
                        onClick: async () =>
                          player.enqueue((await api.getPlaylist(p.id)).entry ?? [])
                      },
                      { separator: true },
                      {
                        label: 'Rename…',
                        onClick: async () => {
                          const name = await ask('Rename playlist:', p.name)
                          if (!name) return
                          await api
                            .updatePlaylist(p.id, { name })
                            .catch((err) => flash(errorMessage(err)))
                          playlistsChanged()
                        }
                      },
                      {
                        label: 'Delete',
                        onClick: async () => {
                          if (!(await confirm(`Delete playlist “${p.name}”?`))) return
                          await api.deletePlaylist(p.id).catch((err) => flash(errorMessage(err)))
                          playlistsChanged()
                          if (route.name === 'playlist' && route.id === p.id)
                            setRoute({ name: 'library' })
                        }
                      }
                    ])
                  }
                })
              )}
            </>
          )}
          <div className="ml-tree-group">Local</div>
          {node('Downloads', { name: 'downloads' }, 1)}
          {node('Skins', { name: 'skins' }, 1)}
          {node('Preferences', { name: 'prefs' }, 1)}
          {settings.offlineMode && <div className="ml-tree-note">Offline mode</div>}
        </div>
        <div className="ml-main">
          {online && (
            <form
              className="ml-search"
              onSubmit={(e) => {
                e.preventDefault()
                if (query.trim()) setRoute({ name: 'search', query: query.trim() })
              }}
            >
              Search:
              <input
                id="ml-search"
                value={query}
                onKeyDown={(e) => {
                  // Down / Escape: from the search box into the results.
                  if (e.key === 'ArrowDown' || (e.key === 'Escape' && !query)) {
                    e.preventDefault()
                    document
                      .querySelector<HTMLElement>(`#ml-window .ml-main .${FOCUS_CLASS}`)
                      ?.focus()
                  } else if (e.key === 'Escape') {
                    setQuery('')
                    if (route.name === 'search') setRoute({ name: 'library' })
                  }
                }}
                onChange={(e) => {
                  setQuery(e.target.value)
                  if (route.name !== 'library' && route.name !== 'search' && e.target.value)
                    setRoute({ name: 'library' })
                }}
                placeholder="filter artists, Enter searches everything"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    if (route.name === 'search') setRoute({ name: 'library' })
                  }}
                >
                  Clear
                </button>
              )}
            </form>
          )}
          <View route={route} query={query} />
        </div>
      </div>
    </NavContext.Provider>
  )
}

function View({ route, query }: { route: Route; query: string }): ReactNode {
  const { session, settings } = useLibrary()
  if (!session) return null
  if (!session.loggedIn && !settings.offlineMode && route.name === 'prefs') return <PrefsView />
  if (!session.loggedIn && !settings.offlineMode && !['downloads', 'skins'].includes(route.name))
    return <LoginForm />
  switch (route.name) {
    case 'library':
      return <LibraryView artistId={route.artistId} albumId={route.albumId} filter={query} />
    case 'search':
      return <SearchView query={route.query} />
    case 'albums':
      return <AlbumListView list={route.list} />
    case 'genres':
      return <GenresView />
    case 'favorites':
      return <FavoritesView />
    case 'random':
      return <RandomView />
    case 'playlist':
      return <PlaylistView key={route.id} id={route.id} />
    case 'downloads':
      return <DownloadsView />
    case 'skins':
      return <SkinsView />
    case 'prefs':
      return <PrefsView />
  }
}
