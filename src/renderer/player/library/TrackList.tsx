import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Playlist, Song } from '@shared/subsonic-types'
import { useStore } from '../store'
import { api, errorMessage } from './api'
import { useLibrary } from './context'
import { duplicateWarning, splitDuplicates, uniqueById } from './dupes'
import { formatDuration } from './format'
import { ListView, type Column } from './ListView'
import { useMenu, type MenuItem } from './Menu'
import { useNavigate } from './nav'
import { usePrompt } from './Prompt'
import { rateMenu, RatingStars } from './Rating'

interface Props {
  songs: Song[]
  /** Extra items appended to the right-click menu (e.g. "Remove from playlist"). */
  extraMenu?: (selected: Song[], rows: Song[]) => MenuItem[]
  onSelectionChange?: (selected: Song[]) => void
  empty?: ReactNode
}

/** Track list shared by every Media Library view. */
export function TrackList({ songs, extraMenu, onSelectionChange, empty }: Props): ReactNode {
  const { player, downloads, flash, playlistsChanged, playlistsVersion } = useLibrary()
  const nowPlaying = useStore(player.nowPlaying)
  const openMenu = useMenu()
  const navigate = useNavigate()
  const { ask, choose } = usePrompt()
  const [starred, setStarred] = useState<Record<string, boolean>>({})
  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [playlists, setPlaylists] = useState<Playlist[]>([])

  useEffect(() => {
    api.getPlaylists().then(setPlaylists, () => setPlaylists([]))
  }, [playlistsVersion])

  const isStarred = (s: Song): boolean => starred[s.id] ?? !!s.starred
  const ratingOf = (s: Song): number => ratings[s.id] ?? s.userRating ?? 0

  /** Resolves to false when the server refused; the error is already shown. */
  const star = async (list: Song[], on: boolean): Promise<boolean> => {
    setStarred((m) => ({ ...m, ...Object.fromEntries(list.map((s) => [s.id, on])) }))
    try {
      await Promise.all(list.map((s) => (on ? api.star({ id: s.id }) : api.unstar({ id: s.id }))))
      return true
    } catch (e) {
      flash(errorMessage(e))
      return false
    }
  }

  /** "Add to favorites" from the menu: skips songs that are already favorites and says so. */
  const addToFavorites = async (list: Song[]): Promise<void> => {
    const { fresh, dupes } = splitDuplicates(
      list,
      list.filter(isStarred).map((s) => s.id)
    )
    const saved = await star(fresh, true)
    if (saved && dupes.length)
      flash(`Added ${fresh.length} to favorites, ${dupes.length} already there`)
  }

  const rate = async (list: Song[], value: number): Promise<void> => {
    setRatings((m) => ({ ...m, ...Object.fromEntries(list.map((s) => [s.id, value])) }))
    try {
      await Promise.all(list.map((s) => api.setRating(s.id, value)))
    } catch (e) {
      flash(errorMessage(e))
    }
  }

  // One add at a time: a second one would replace the first one's dialog.
  const addingToPlaylist = useRef(false)

  const addToPlaylist = async (list: Song[], playlist: Playlist | null): Promise<void> => {
    if (addingToPlaylist.current) return flash('Still adding to a playlist')
    addingToPlaylist.current = true
    try {
      if (playlist) {
        // If the playlist cannot be read, add without the duplicate check.
        const current = await api.getPlaylist(playlist.id).then(
          (p) => p.entry ?? [],
          () => []
        )
        const { fresh, dupes } = splitDuplicates(
          list,
          current.map((s) => s.id)
        )
        let adding = list
        if (dupes.length) {
          const choice = await choose(
            duplicateWarning(dupes, list.length, playlist.name),
            fresh.length ? ['Add all', 'Skip duplicates'] : ['Add anyway']
          )
          if (!choice) return
          if (choice === 'Skip duplicates') adding = uniqueById(fresh)
        }
        await api.updatePlaylist(playlist.id, { songIdToAdd: adding.map((s) => s.id) })
        flash(`Added ${adding.length} to ${playlist.name}`)
      } else {
        const name = await ask('New playlist name:')
        if (!name) return
        await api.createPlaylist(
          name,
          list.map((s) => s.id)
        )
        flash(`Created ${name}`)
      }
      playlistsChanged()
    } catch (e) {
      flash(errorMessage(e))
    } finally {
      addingToPlaylist.current = false
    }
  }

  const menuFor = (selected: Song[], rows: Song[]): MenuItem[] => {
    const first = selected[0]
    const allDownloaded = selected.every((s) => downloads.get(s.id)?.status === 'done')
    const allStarred = selected.every(isStarred)
    return [
      { label: 'Play selection', onClick: () => player.play(selected) },
      { label: 'Enqueue selection', onClick: () => player.enqueue(selected) },
      { label: 'Play all from here', onClick: () => player.play(rows, rows.indexOf(first!)) },
      { separator: true },
      {
        label: 'Add to playlist',
        submenu: [
          { label: 'New playlist…', onClick: () => void addToPlaylist(selected, null) },
          ...(playlists.length ? [{ separator: true }] : []),
          ...playlists.map((p) => ({
            label: p.name,
            onClick: () => void addToPlaylist(selected, p)
          }))
        ]
      },
      {
        label: allStarred ? 'Remove from favorites' : 'Add to favorites',
        onClick: () => void (allStarred ? star(selected, false) : addToFavorites(selected))
      },
      rateMenu(selected.length === 1 ? ratingOf(first!) : null, (n) => void rate(selected, n)),
      allDownloaded
        ? {
            label: 'Remove download',
            onClick: () => void window.skinamp.downloads.remove(selected.map((s) => s.id))
          }
        : {
            label: 'Download for offline',
            onClick: () => {
              void window.skinamp.downloads.add(selected)
              flash(`Downloading ${selected.length} track${selected.length === 1 ? '' : 's'}`)
            }
          },
      { separator: true },
      {
        label: 'Go to artist',
        disabled: !first?.artistId,
        onClick: () => first?.artistId && navigate({ name: 'library', artistId: first.artistId })
      },
      {
        label: 'Go to album',
        disabled: !first?.albumId,
        onClick: () =>
          first?.albumId &&
          navigate({ name: 'library', artistId: first.artistId, albumId: first.albumId })
      },
      ...(extraMenu?.(selected, rows) ?? [])
    ]
  }

  const columns: Column<Song>[] = [
    {
      key: 'artist',
      label: 'Artist',
      width: '2fr',
      render: (s) => s.artist,
      sortValue: (s) => s.artist ?? ''
    },
    {
      key: 'title',
      label: 'Title',
      width: '3fr',
      render: (s) => s.title,
      sortValue: (s) => s.title
    },
    {
      key: 'album',
      label: 'Album',
      width: '2fr',
      render: (s) => s.album,
      sortValue: (s) => s.album ?? ''
    },
    {
      key: 'length',
      label: 'Length',
      width: '46px',
      align: 'right',
      render: (s) => formatDuration(s.duration),
      sortValue: (s) => s.duration ?? 0
    },
    {
      key: 'track',
      label: 'Track #',
      width: '46px',
      align: 'right',
      render: (s) => s.track ?? '',
      sortValue: (s) => (s.discNumber ?? 0) * 1000 + (s.track ?? 0)
    },
    {
      key: 'genre',
      label: 'Genre',
      width: '1fr',
      render: (s) => s.genre,
      sortValue: (s) => s.genre ?? ''
    },
    {
      key: 'year',
      label: 'Year',
      width: '38px',
      align: 'right',
      render: (s) => s.year ?? '',
      sortValue: (s) => s.year ?? 0
    },
    {
      key: 'rating',
      label: 'Rating',
      width: '58px',
      render: (s) => <RatingStars value={ratingOf(s)} onRate={(n) => void rate([s], n)} />,
      sortValue: (s) => ratingOf(s)
    },
    {
      key: 'fav',
      label: '♥',
      width: '18px',
      align: 'center',
      render: (s) => (
        <span
          className={`ml-heart ${isStarred(s) ? 'on' : ''}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => void star([s], !isStarred(s))}
        >
          {isStarred(s) ? '♥' : '♡'}
        </span>
      ),
      sortValue: (s) => (isStarred(s) ? 1 : 0)
    },
    {
      key: 'dl',
      label: '⬇',
      width: '18px',
      align: 'center',
      render: (s) => {
        const d = downloads.get(s.id)
        return d?.status === 'done'
          ? '⬇'
          : d?.status === 'downloading' || d?.status === 'queued'
            ? '…'
            : ''
      },
      sortValue: (s) => (downloads.get(s.id)?.status === 'done' ? 1 : 0)
    }
  ]

  return (
    <ListView
      storageKey="tracks"
      rows={songs}
      columns={columns}
      rowKey={(s, i) => `${s.id}-${i}`}
      onActivate={(rows, i) => player.play(rows, i)}
      onEnqueue={(sel) => player.enqueue(sel)}
      onSelectionChange={onSelectionChange}
      onContextMenu={(e, selected, rows) => openMenu(e, menuFor(selected, rows))}
      isCurrent={(s) => nowPlaying.song?.id === s.id}
      empty={empty}
    />
  )
}
