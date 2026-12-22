import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Album, Song } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { useLibrary } from '../context'
import { formatDuration } from '../format'
import { useAsync } from '../hooks'
import { ListView, type Column } from '../ListView'
import { useMenu } from '../Menu'
import { Loading, PaneList, Split, TrackFooter } from '../parts'
import { TrackList } from '../TrackList'

const ALL = '__all__'

async function songsOfAlbums(albums: Album[]): Promise<Song[]> {
  const full = await Promise.all(albums.map((a) => api.getAlbum(a.id)))
  return full.flatMap((a) => a.song ?? [])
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
            {artists.loading ? (
              <Loading />
            ) : artists.error ? (
              <Loading error={artists.error} retry={artists.reload} />
            ) : (
              <PaneList
                title={`Artist (${artistItems.length})`}
                detailTitle="Albums"
                items={artistItems}
                selectedId={artist}
                onSelect={(id) => {
                  setArtist(id)
                  setAlbum(ALL)
                }}
              />
            )}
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
                          onClick: () =>
                            void api.star({ albumId: id }).then(() => flash('Added to favorites'))
                        }
                      ]
                    : [])
                ])
              }
            />
          </div>
        }
        bottom={
          tracks.error ? (
            <Loading error={tracks.error} retry={tracks.reload} />
          ) : (
            <TrackList
              songs={songs}
              onSelectionChange={setSelected}
              empty={artist ? (tracks.loading ? 'Loading…' : 'No tracks') : 'Select an artist'}
            />
          )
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

  if (result.loading || result.error) return <Loading error={result.error} retry={result.reload} />
  const r = result.data ?? {}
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
              selectedId={pick?.kind === 'artist' ? pick.id : null}
              onSelect={(id) => setPick({ kind: 'artist', id })}
            />
            <PaneList
              title={`Albums (${r.album?.length ?? 0})`}
              detailTitle="Artist"
              items={(r.album ?? []).map((a) => ({ id: a.id, label: a.name, detail: a.artist }))}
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
            empty={picked.loading ? 'Loading…' : `No songs match “${query}”`}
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
          albums.loading || albums.error ? (
            <Loading error={albums.error} retry={albums.reload} />
          ) : (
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
                  }
                ])
              }
              empty="No albums"
            />
          )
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
  const songs = useAsync(
    () => (genre ? api.getSongsByGenre(genre, 500) : Promise.resolve([])),
    [genre]
  )
  const items = useMemo(
    () =>
      [...(genres.data ?? [])]
        .sort((a, b) => a.value.localeCompare(b.value))
        .map((g) => ({ id: g.value, label: g.value, detail: g.songCount ?? '' })),
    [genres.data]
  )
  if (genres.loading || genres.error) return <Loading error={genres.error} retry={genres.reload} />
  const list = songs.data ?? []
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
          />
        }
        bottom={
          <TrackList
            songs={list}
            onSelectionChange={setSelected}
            empty={genre ? (songs.loading ? 'Loading…' : 'No songs') : 'Select a genre'}
          />
        }
      />
      <TrackFooter songs={list} selected={selected} />
    </>
  )
}
