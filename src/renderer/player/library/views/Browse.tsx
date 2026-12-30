import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Album, Song } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { useLibrary } from '../context'
import { formatDuration } from '../format'
import { genreCounts, genreScope, rememberGenreCount } from '../genreCounts'
import { useAsync } from '../hooks'
import { ListView, type Column } from '../ListView'
import { useMenu } from '../Menu'
import { listStatus, PaneList, Split, TrackFooter } from '../parts'
import { rateMenu, RatingStars } from '../Rating'
import { TrackList } from '../TrackList'

const ALL = '__all__'

async function songsOfAlbums(albums: Album[]): Promise<Song[]> {
  const full = await Promise.all(albums.map((a) => api.getAlbum(a.id)))
  return full.flatMap((a) => a.song ?? [])
}

/**
 * Album ratings, shown at once and then saved to the server. The server's
 * "Top Rated" list goes by these, not by track ratings.
 */
function useAlbumRatings(): {
  ratingOf: (album: Album) => number
  rate: (albums: Album[], value: number) => Promise<void>
} {
  const { flash } = useLibrary()
  const [ratings, setRatings] = useState<Record<string, number>>({})
  return {
    ratingOf: (a) => ratings[a.id] ?? a.userRating ?? 0,
    rate: async (list, value) => {
      setRatings((m) => ({ ...m, ...Object.fromEntries(list.map((a) => [a.id, value])) }))
      try {
        await Promise.all(list.map((a) => api.setRating(a.id, value)))
      } catch (e) {
        flash(errorMessage(e))
      }
    }
  }
}

/** Artist | Album panes over a track list: Winamp's "Audio" view. */
export function LibraryView({
  artistId,
  albumId,
  filter
}: {
  artistId?: string
  albumId?: string
  filter: string
}): ReactNode {
  const { flash } = useLibrary()
  const openMenu = useMenu()
  const { player } = useLibrary()
  const artists = useAsync(() => api.getArtists(), [])
  const [artist, setArtist] = useState<string | null>(artistId ?? null)
  const [album, setAlbum] = useState<string>(albumId ?? ALL)
  const [ratio, setRatio] = useState(0.42)
  const [selected, setSelected] = useState<Song[]>([])
  const { ratingOf, rate } = useAlbumRatings()
  // Albums added to favorites since the artist was loaded.
  const [starredAlbums, setStarredAlbums] = useState<Set<string>>(new Set())

  useEffect(() => {
    setArtist(artistId ?? null)
    setAlbum(albumId ?? ALL)
  }, [artistId, albumId])

  const artistItems = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (artists.data ?? [])
      .flatMap((i) => i.artist ?? [])
      .filter((a) => !q || a.name.toLowerCase().includes(q))
      .map((a) => ({ id: a.id, label: a.name, detail: a.albumCount ?? '' }))
  }, [artists.data, filter])

  const artistData = useAsync(
    () => (artist ? api.getArtist(artist) : Promise.resolve(null)),
    [artist]
  )
  const albums = useMemo(() => artistData.data?.album ?? [], [artistData.data])
  const albumItems = useMemo(
    () => [
      { id: ALL, label: `All (${albums.length} albums)`, detail: '' },
      ...albums.map((a) => ({ id: a.id, label: a.name, detail: a.year ?? '' }))
    ],
    [albums]
  )

  const tracks = useAsync(async () => {
    if (!artist) return [] as Song[]
    if (album !== ALL) return (await api.getAlbum(album)).song ?? []
    return songsOfAlbums(albums)
  }, [artist, album, albums])

  const songsFor = async (albumIdOrAll: string): Promise<Song[]> => {
    try {
      return albumIdOrAll === ALL
        ? await songsOfAlbums(albums)
        : ((await api.getAlbum(albumIdOrAll)).song ?? [])
    } catch (e) {
      flash(errorMessage(e))
      return []
    }
  }

  const songs = tracks.data ?? []
  return (
    <>
      <Split
        ratio={ratio}
        onRatio={setRatio}
        top={
          <div className="ml-panes">
            <PaneList
              empty={listStatus(artists, 'No artists')}
              title={`Artist (${artistItems.length})`}
              detailTitle="Albums"
              items={artistItems}
              selectedId={artist}
              onSelect={(id) => {
                setArtist(id)
                setAlbum(ALL)
              }}
            />
            <PaneList
              title="Album"
              detailTitle="Year"
              items={artist ? albumItems : []}
              selectedId={album}
              onSelect={setAlbum}
              onActivate={async (id) => player.play(await songsFor(id))}
              onContextMenu={(e, id) =>
                openMenu(e, [
                  { label: 'Play album', onClick: async () => player.play(await songsFor(id)) },
                  {
                    label: 'Enqueue album',
                    onClick: async () => player.enqueue(await songsFor(id))
                  },
                  {
                    label: 'Download album',
                    onClick: async () => {
                      const s = await songsFor(id)
                      void window.skinamp.downloads.add(s)
                      flash(`Downloading ${s.length} tracks`)
                    }
                  },
                  ...(id !== ALL
                    ? [
                        {
                          label: 'Add album to favorites',
                          onClick: () => {
                            const known =
                              starredAlbums.has(id) || albums.some((a) => a.id === id && a.starred)
                            // Sent either way: what this window knows may be out of date.
                            void api.star({ albumId: id }).then(
                              () => {
                                setStarredAlbums((prev) => new Set(prev).add(id))
                                flash(
                                  known ? 'Album is already in favorites' : 'Added to favorites'
                                )
                              },
                              (err) => flash(errorMessage(err))
                            )
                          }
                        },
                        ...albums
                          .filter((a) => a.id === id)
                          .map((a) => rateMenu(ratingOf(a), (n) => void rate([a], n)))
                      ]
                    : [])
                ])
              }
            />
          </div>
        }
        bottom={
          <TrackList
            songs={tracks.error ? [] : songs}
            onSelectionChange={setSelected}
            empty={artist ? listStatus(tracks, 'No tracks') : 'Select an artist'}
          />
        }
      />
      <TrackFooter songs={songs} selected={selected} />
    </>
  )
}

/** Server-side search: artists and albums on top, matching songs below. */
export function SearchView({ query }: { query: string }): ReactNode {
  const { player } = useLibrary()
  const result = useAsync(() => api.search3(query, 50), [query])
  const [ratio, setRatio] = useState(0.35)
  const [pick, setPick] = useState<{ kind: 'artist' | 'album'; id: string } | null>(null)
  const [selected, setSelected] = useState<Song[]>([])

  useEffect(() => setPick(null), [query])

  const picked = useAsync(async () => {
    if (!pick) return null
    if (pick.kind === 'album') return (await api.getAlbum(pick.id)).song ?? []
    const a = await api.getArtist(pick.id)
    return songsOfAlbums(a.album ?? [])
  }, [pick?.kind, pick?.id])

  const r = result.data ?? {}
  const searching = listStatus(result, null)
  const songs = picked.data ?? r.song ?? []
  return (
    <>
      <Split
        ratio={ratio}
        onRatio={setRatio}
        top={
          <div className="ml-panes">
            <PaneList
              title={`Artists (${r.artist?.length ?? 0})`}
              items={(r.artist ?? []).map((a) => ({ id: a.id, label: a.name }))}
              empty={searching}
              selectedId={pick?.kind === 'artist' ? pick.id : null}
              onSelect={(id) => setPick({ kind: 'artist', id })}
            />
            <PaneList
              title={`Albums (${r.album?.length ?? 0})`}
              detailTitle="Artist"
              items={(r.album ?? []).map((a) => ({ id: a.id, label: a.name, detail: a.artist }))}
              empty={searching}
              selectedId={pick?.kind === 'album' ? pick.id : null}
              onSelect={(id) => setPick({ kind: 'album', id })}
              onActivate={async (id) => player.play((await api.getAlbum(id)).song ?? [])}
            />
          </div>
        }
        bottom={
          <TrackList
            songs={songs}
            onSelectionChange={setSelected}
            empty={searching ?? listStatus(picked, `No songs match “${query}”`)}
          />
        }
      />
      <TrackFooter songs={songs} selected={selected}>
        {pick && <button onClick={() => setPick(null)}>Show all songs</button>}
      </TrackFooter>
    </>
  )
}

const LIST_LIMIT = 500

/** Album lists (recently added, most played, …) over the selected album's tracks. */
export function AlbumListView({
  list
}: {
  list: 'newest' | 'recent' | 'frequent' | 'highest' | 'random'
}): ReactNode {
  const { player, flash } = useLibrary()
  const openMenu = useMenu()
  const albums = useAsync(() => api.getAlbumList2(list, LIST_LIMIT), [list])
  const [chosen, setChosen] = useState<Album[]>([])
  const [ratio, setRatio] = useState(0.5)
  const [selected, setSelected] = useState<Song[]>([])
  const tracks = useAsync(
    () => (chosen.length ? songsOfAlbums(chosen) : Promise.resolve([])),
    [chosen]
  )
  const { ratingOf, rate } = useAlbumRatings()
  useEffect(() => setChosen([]), [list])

  const columns: Column<Album>[] = [
    { key: 'name', label: 'Album', width: '3fr', render: (a) => a.name, sortValue: (a) => a.name },
    {
      key: 'artist',
      label: 'Artist',
      width: '2fr',
      render: (a) => a.artist,
      sortValue: (a) => a.artist ?? ''
    },
    {
      key: 'year',
      label: 'Year',
      width: '40px',
      align: 'right',
      render: (a) => a.year ?? '',
      sortValue: (a) => a.year ?? 0
    },
    {
      key: 'genre',
      label: 'Genre',
      width: '1fr',
      render: (a) => a.genre,
      sortValue: (a) => a.genre ?? ''
    },
    {
      key: 'tracks',
      label: 'Tracks',
      width: '44px',
      align: 'right',
      render: (a) => a.songCount ?? '',
      sortValue: (a) => a.songCount ?? 0
    },
    {
      key: 'length',
      label: 'Length',
      width: '52px',
      align: 'right',
      render: (a) => formatDuration(a.duration),
      sortValue: (a) => a.duration ?? 0
    },
    {
      key: 'plays',
      label: 'Plays',
      width: '40px',
      align: 'right',
      render: (a) => a.playCount ?? '',
      sortValue: (a) => a.playCount ?? 0
    },
    {
      key: 'rating',
      label: 'Rating',
      width: '58px',
      render: (a) => <RatingStars value={ratingOf(a)} onRate={(n) => void rate([a], n)} />,
      sortValue: (a) => ratingOf(a)
    }
  ]

  const withSongs = async (list: Album[], fn: (s: Song[]) => void): Promise<void> => {
    try {
      fn(await songsOfAlbums(list))
    } catch (e) {
      flash(errorMessage(e))
    }
  }

  const songs = tracks.data ?? []
  return (
    <>
      <Split
        ratio={ratio}
        onRatio={setRatio}
        top={
          <ListView
            storageKey="albums"
            rows={albums.data ?? []}
            columns={columns}
            rowKey={(a) => a.id}
            onSelectionChange={setChosen}
            onActivate={(rows, i) => void withSongs([rows[i]!], (s) => player.play(s))}
            onEnqueue={(sel) => void withSongs(sel, (s) => player.enqueue(s))}
            onContextMenu={(e, sel) =>
              openMenu(e, [
                { label: 'Play', onClick: () => void withSongs(sel, (s) => player.play(s)) },
                {
                  label: 'Enqueue',
                  onClick: () => void withSongs(sel, (s) => player.enqueue(s))
                },
                {
                  label: 'Download for offline',
                  onClick: () =>
                    void withSongs(sel, (s) => {
                      void window.skinamp.downloads.add(s)
                      flash(`Downloading ${s.length} tracks`)
                    })
                },
                rateMenu(sel.length === 1 ? ratingOf(sel[0]!) : null, (n) => void rate(sel, n))
              ])
            }
            empty={listStatus(albums, 'No albums')}
          />
        }
        bottom={
          <TrackList
            songs={songs}
            onSelectionChange={setSelected}
            empty={tracks.loading ? 'Loading…' : 'Select an album'}
          />
        }
      />
      <TrackFooter songs={songs} selected={selected} />
    </>
  )
}

export function GenresView(): ReactNode {
  const genres = useAsync(() => api.getGenres(), [])
  const [genre, setGenre] = useState<string | null>(null)
  const [ratio, setRatio] = useState(0.4)
  const [selected, setSelected] = useState<Song[]>([])
  // The server counts only songs tagged with the genre, so each row shows the
  // number of songs the genre really lists once that is known.
  const scope = genreScope(useLibrary().session)
  const [counts, setCounts] = useState(() => genreCounts(scope))
  const songs = useAsync(async () => {
    if (!genre) return []
    const list = await api.getAllSongsByGenre(genre)
    setCounts(rememberGenreCount(scope, genre, list.length))
    return list
  }, [genre])
  // Genres not opened yet are counted one at a time in the background.
  useEffect(() => {
    const list = genres.data
    if (!list) return
    let alive = true
    void (async () => {
      for (const g of list) {
        if (!alive) return
        if (genreCounts(scope).has(g.value)) continue
        try {
          const found = await api.getAllSongsByGenre(g.value)
          const next = rememberGenreCount(scope, g.value, found.length)
          if (alive) setCounts(next)
        } catch {
          // The row keeps the server's number.
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [genres.data, scope])
  const items = useMemo(
    () =>
      [...(genres.data ?? [])]
        .sort((a, b) => a.value.localeCompare(b.value))
        .map((g) => ({
          id: g.value,
          label: g.value,
          detail: counts.get(g.value) ?? g.songCount ?? ''
        })),
    [genres.data, counts]
  )
  useEffect(() => setSelected([]), [genre])
  // While a genre loads, and after it fails, `songs.data` still holds the one picked before it.
  const stale = songs.loading || !!songs.error
  const list = useMemo(() => (stale ? [] : (songs.data ?? [])), [stale, songs.data])
  return (
    <>
      <Split
        ratio={ratio}
        onRatio={setRatio}
        top={
          <PaneList
            title={`Genre (${items.length})`}
            detailTitle="Songs"
            items={items}
            selectedId={genre}
            onSelect={setGenre}
            empty={listStatus(genres, 'No genres')}
          />
        }
        bottom={
          <TrackList
            songs={list}
            onSelectionChange={setSelected}
            empty={genre ? listStatus(songs, 'No songs') : 'Select a genre'}
          />
        }
      />
      <TrackFooter songs={list} selected={selected} />
    </>
  )
}
