import { useRef, useState, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Song } from '@shared/subsonic-types'
import { api } from '../api'
import { toggleStar, useSongActions } from '../actions'
import { formatDuration } from '../format'
import { useApp } from '../state'
import { useContextMenu, type MenuItem } from './ContextMenu'
import { Heart, Rating } from './common'

const ROW_HEIGHT = 30

interface Props {
  songs: Song[]
  showAlbum?: boolean
  showTrackNumber?: boolean
  /** Extra context-menu entries for a row (e.g. "Remove from playlist"). */
  extraMenu?: (song: Song, index: number) => MenuItem[]
}

export function SongTable({
  songs,
  showAlbum = true,
  showTrackNumber = false,
  extraMenu
}: Props): ReactNode {
  const { nowPlaying, downloads, toast, navigate } = useApp()
  const { play, menuFor } = useSongActions()
  const openMenu = useContextMenu()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [starred, setStarred] = useState<Record<string, boolean>>({})
  const [ratings, setRatings] = useState<Record<string, number>>({})

  const virtualizer = useVirtualizer({
    count: songs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12
  })

  const isStarred = (s: Song): boolean => starred[s.id] ?? !!s.starred
  const ratingOf = (s: Song): number => ratings[s.id] ?? s.userRating ?? 0

  const onStar = async (s: Song): Promise<void> => {
    const was = isStarred(s)
    setStarred((m) => ({ ...m, [s.id]: !was }))
    const err = await toggleStar('id', s.id, was)
    if (err) {
      setStarred((m) => ({ ...m, [s.id]: was }))
      toast(err)
    }
  }

  const onRate = async (s: Song, value: number): Promise<void> => {
    const prev = ratingOf(s)
    setRatings((m) => ({ ...m, [s.id]: value }))
    try {
      await api.setRating(s.id, value)
    } catch {
      setRatings((m) => ({ ...m, [s.id]: prev }))
      toast('Could not save rating')
    }
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (selected === null) return
    if (e.key === 'ArrowDown') setSelected(Math.min(songs.length - 1, selected + 1))
    else if (e.key === 'ArrowUp') setSelected(Math.max(0, selected - 1))
    else if (e.key === 'Enter') play(songs, selected)
    else return
    e.preventDefault()
  }

  return (
    <div className="song-table" role="grid" aria-rowcount={songs.length}>
      <div className={`song-row head ${showAlbum ? 'with-album' : ''}`} role="row">
        <span className="c-num">#</span>
        <span className="c-title">Title</span>
        <span className="c-artist">Artist</span>
        {showAlbum && <span className="c-album">Album</span>}
        <span className="c-rating">Rating</span>
        <span className="c-dur">Time</span>
        <span className="c-heart" />
      </div>
      <div className="song-scroll" ref={scrollRef} tabIndex={0} onKeyDown={onKeyDown}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((row) => {
            const s = songs[row.index]!
            const current = nowPlaying.song?.id === s.id
            const dl = downloads.get(s.id)
            return (
              <div
                key={`${s.id}-${row.index}`}
                role="row"
                className={[
                  'song-row',
                  showAlbum ? 'with-album' : '',
                  current ? 'current' : '',
                  selected === row.index ? 'selected' : '',
                  row.index % 2 ? 'odd' : ''
                ].join(' ')}
                style={{ transform: `translateY(${row.start}px)`, height: ROW_HEIGHT }}
                onClick={() => setSelected(row.index)}
                onDoubleClick={() => play(songs, row.index)}
                onContextMenu={(e) => {
                  setSelected(row.index)
                  openMenu(e, menuFor([s], row.index, songs, extraMenu?.(s, row.index)))
                }}
              >
                <span className="c-num">
                  {current && nowPlaying.status === 'PLAYING'
                    ? '▶'
                    : showTrackNumber
                      ? (s.track ?? row.index + 1)
                      : row.index + 1}
                </span>
                <span className="c-title" title={s.title}>
                  {s.title}
                  {dl?.status === 'done' && (
                    <span className="badge" title="Downloaded">
                      ⬇
                    </span>
                  )}
                  {dl?.status === 'downloading' && <span className="badge muted">…</span>}
                </span>
                <span className="c-artist">
                  {s.artistId ? (
                    <a
                      onClick={(e) => (
                        e.stopPropagation(),
                        navigate({ name: 'artist', id: s.artistId! })
                      )}
                    >
                      {s.artist}
                    </a>
                  ) : (
                    s.artist
                  )}
                </span>
                {showAlbum && (
                  <span className="c-album">
                    {s.albumId ? (
                      <a
                        onClick={(e) => (
                          e.stopPropagation(),
                          navigate({ name: 'album', id: s.albumId! })
                        )}
                      >
                        {s.album}
                      </a>
                    ) : (
                      s.album
                    )}
                  </span>
                )}
                <span className="c-rating">
                  <Rating value={ratingOf(s)} onChange={(v) => void onRate(s, v)} />
                </span>
                <span className="c-dur">{formatDuration(s.duration)}</span>
                <span className="c-heart">
                  <Heart on={isStarred(s)} onToggle={() => void onStar(s)} />
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
