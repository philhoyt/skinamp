import type { ReactNode } from 'react'
import type { Song } from '@shared/subsonic-types'
import { useStore } from '../store'
import { useLibrary } from './context'
import { formatDuration } from './format'
import { ListView, type Column } from './ListView'
import { useMenu, type MenuItem } from './Menu'
import { useNavigate } from './nav'
import { RatingStars } from './Rating'
import { useTrackActions } from './trackActions'

interface Props {
  songs: Song[]
  /** Extra items appended to the right-click menu (e.g. "Remove from playlist"). */
  extraMenu?: (selected: Song[], rows: Song[]) => MenuItem[]
  onSelectionChange?: (selected: Song[]) => void
  empty?: ReactNode
}

/** Track list shared by every Media Library view. */
export function TrackList({ songs, extraMenu, onSelectionChange, empty }: Props): ReactNode {
  const { player, downloads } = useLibrary()
  const nowPlaying = useStore(player.nowPlaying)
  const openMenu = useMenu()
  const navigate = useNavigate()
  const { isStarred, ratingOf, star, rate, menuItems } = useTrackActions()

  const menuFor = (selected: Song[], rows: Song[]): MenuItem[] => {
    const first = selected[0]
    const actions = menuItems(selected)
    return [
      { label: 'Play selection', onClick: () => player.play(selected) },
      { label: 'Enqueue selection', onClick: () => player.enqueue(selected) },
      { label: 'Play all from here', onClick: () => player.play(rows, rows.indexOf(first!)) },
      { separator: true },
      ...actions,
      ...(actions.length ? [{ separator: true }] : []),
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
