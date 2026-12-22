import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Playlist } from '@shared/subsonic-types'
import { useStore } from '../store'
import { api, errorMessage } from './api'
import { useLibrary } from './context'
import { FOCUS_CLASS, moveFocus, navigate, pageSize, useTypeAhead } from './keys'
import { MenuProvider, useMenu } from './Menu'
import { NavContext, type Route } from './nav'
import { PromptProvider, usePrompt } from './Prompt'
import { AlbumListView, GenresView, LibraryView, SearchView } from './views/Browse'
import { DownloadsView, FavoritesView, PlaylistView, RandomView } from './views/Lists'
import { LoginForm, PrefsView, SkinsView } from './views/Prefs'

const TITLE = 'WINAMP LIBRARY'
const MIN = { width: 400, height: 220 }
const SNAP = 10

/** Winamp 5-style Media Library, drawn with the current skin's gen.bmp frame and genex colors. */
export function MediaLibrary(): ReactNode {
  const { player } = useLibrary()
  const win = useStore(player.library)
  const genex = useStore(player.genex)
  const rootRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState(false)

  // Window focus: the library is "selected" after a click inside it.
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const inside = !!rootRef.current?.contains(e.target as Node)
      setSelected(inside)
      if (inside) player.focusLibrary()
    }
    document.addEventListener('mousedown', onDown, true)
    return () => document.removeEventListener('mousedown', onDown, true)
  }, [player])

  // Like Winamp, the clicked window comes to the front.
  useEffect(() => {
    const host = document.getElementById('ml-host')
    if (host) host.style.zIndex = selected ? '5' : '-1'
  }, [selected])

  // Keys typed in the library must not trigger Webamp's global hotkeys.
  // This listens on #ml-host, React's root: stopping keys any lower would also
  // hide them from React's own onKeyDown handlers, which run at the root.
  useEffect(() => {
    const el = document.getElementById('ml-host')
    if (!el) return
    const stop = (e: KeyboardEvent): void => {
      e.stopPropagation()
      if (e.type === 'keydown' && (e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        const search = document.getElementById('ml-search') as HTMLInputElement | null
        search?.focus()
        search?.select()
      }
    }
    el.addEventListener('keydown', stop)
    el.addEventListener('keypress', stop)
    return () => {
      el.removeEventListener('keydown', stop)
      el.removeEventListener('keypress', stop)
    }
  }, [])

  const bounds = useCallback(() => rootRef.current?.getBoundingClientRect() ?? null, [])

  if (!win.open) return null

  const style = {
    transform: `translate(${win.x}px, ${win.y}px)`,
    width: win.width,
    height: win.height,
    ...genexVars(genex)
  } as React.CSSProperties

  return (
    <div
      id="ml-window"
      ref={rootRef}
      className={`gen-window ${selected ? 'selected' : ''}`}
      style={style}
    >
      <div className="gen-top" onMouseDown={(e) => startMove(e, player)}>
        <div className="gen-top-left" />
        <div className="gen-top-left-fill" />
        <div className="gen-top-left-end" />
        <div className="gen-top-title">
          {TITLE.split('').map((c, i) => (
            <div
              key={i}
              className={`gen-text-letter gen-text-${c === ' ' ? 'space' : c.toLowerCase()}`}
            />
          ))}
        </div>
        <div className="gen-top-right-end" />
        <div className="gen-top-right-fill" />
        <div className="gen-top-right">
          <div
            className="gen-close selected"
            title="Close"
            onMouseDown={(e) => {
              e.stopPropagation()
              e.currentTarget.classList.add('winamp-active')
            }}
            onMouseUp={(e) => e.currentTarget.classList.remove('winamp-active')}
            onClick={() => player.library.set((l) => ({ ...l, open: false }))}
          />
        </div>
      </div>
      <div className="gen-middle">
        <div className="gen-middle-left">
          <div className="gen-middle-left-bottom" />
        </div>
        <div className="gen-middle-center ml-content">
          <PromptProvider>
            <MenuProvider bounds={bounds}>
              <LibraryBody />
            </MenuProvider>
          </PromptProvider>
        </div>
        <div className="gen-middle-right">
          <div className="gen-middle-right-bottom" />
        </div>
      </div>
      <div className="gen-bottom">
        <div className="gen-bottom-left" />
        <div className="gen-bottom-right">
          <div className="ml-resize" onMouseDown={(e) => startResize(e, player)} />
        </div>
      </div>
    </div>
  )
}

type PlayerCtl = ReturnType<typeof useLibrary>['player']

/** Drag the library window; edges snap to the other Winamp windows and the screen. */
function startMove(e: React.MouseEvent, player: PlayerCtl): void {
  if (e.button !== 0) return
  e.preventDefault()
  const { clientX, clientY } = e
  void player.layout.expand().then((off) => {
    if (!player.layout.isMouseDown) return
    const start = { mx: clientX + off.x, my: clientY + off.y, ...player.library.get() }
    const others = [...document.querySelectorAll<HTMLElement>('#webamp .window')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
    const move = (ev: MouseEvent): void => {
      let x = start.x + ev.clientX - start.mx
      let y = start.y + ev.clientY - start.my
      ;[x, y] = snap(x, y, start.width, start.height, others)
      player.library.set((l) => ({ ...l, x: Math.round(x), y: Math.round(y) }))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
}

function startResize(e: React.MouseEvent, player: PlayerCtl): void {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const { clientX, clientY } = e
  void player.layout.expand().then((off) => {
    if (!player.layout.isMouseDown) return
    const start = { mx: clientX + off.x, my: clientY + off.y, ...player.library.get() }
    const move = (ev: MouseEvent): void => {
      const width = Math.max(MIN.width, Math.round(start.width + ev.clientX - start.mx))
      const height = Math.max(MIN.height, Math.round(start.height + ev.clientY - start.my))
      player.library.set((l) => ({ ...l, width, height }))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
}

function snap(x: number, y: number, w: number, h: number, others: DOMRect[]): [number, number] {
  const xs: number[] = [0, window.innerWidth - w]
  const ys: number[] = [0, window.innerHeight - h]
  for (const r of others) {
    xs.push(r.right, r.left - w, r.left, r.right - w)
    ys.push(r.bottom, r.top - h, r.top, r.bottom - h)
  }
  const near = (v: number, list: number[]): number => {
    for (const c of list) if (Math.abs(v - c) < SNAP) return c
    return v
  }
  return [near(x, xs), near(y, ys)]
}

function genexVars(g: ReturnType<PlayerCtl['genex']['get']>): Record<string, string> {
  const c = g ?? {
    itemBackground: '#000000',
    itemForeground: '#00ff00',
    windowBackground: '#383850',
    buttonText: '#ffffff',
    windowText: '#ffffff',
    divider: '#5a5a7a',
    playlistSelection: '#0000c6',
    listHeaderBackground: '#4a4a66',
    listHeaderText: '#ffffff',
    listHeaderFrameTopAndLeft: '#76769a',
    listHeaderFrameBottomAndRight: '#24243a',
    listHeaderFramePressed: '#383850',
    listHeaderDeadArea: '#383850',
    scrollbarOne: '#4a4a66',
    scrollbarTwo: '#76769a',
    pressedScrollbarOne: '#24243a',
    pressedScrollbarTwo: '#4a4a66',
    scrollbarDeadArea: '#000000',
    listTextHighlighted: '#ffffff',
    listTextHighlightedBackground: '#0000c6',
    listTextSelected: '#ffffff',
    listTextSelectedBackground: '#0000c6'
  }
  return Object.fromEntries(
    Object.entries(c).map(([k, v]) => [
      `--gx-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`,
      v
    ])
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

function LibraryBody(): ReactNode {
  const { session, settings, playlistsVersion, playlistsChanged, flash, player } = useLibrary()
  const { ask, confirm } = usePrompt()
  const openMenu = useMenu()
  const [route, setRoute] = useState<Route>({ name: 'library' })
  const typeAhead = useTypeAhead()
  const [query, setQuery] = useState('')
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const online = !!session?.loggedIn && !settings.offlineMode

  useEffect(() => {
    if (!online) return
    api.getPlaylists().then(setPlaylists, () => setPlaylists([]))
  }, [online, playlistsVersion])

  // Offline or logged out: only local pages make sense.
  useEffect(() => {
    if (!online && !['downloads', 'skins', 'prefs'].includes(route.name)) {
      setRoute(settings.offlineMode ? { name: 'downloads' } : { name: 'prefs' })
    }
  }, [online, route.name, settings.offlineMode])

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
