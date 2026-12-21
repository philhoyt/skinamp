import type { ReactNode } from 'react'
import type { Album } from '@shared/subsonic-types'
import { api, player } from '../api'
import { useSongActions } from '../actions'
import { useApp } from '../state'
import { useContextMenu } from './ContextMenu'
import { useAddToPlaylist } from './PlaylistPicker'
import { Cover } from './common'

export function AlbumGrid({
  albums,
  onEndReached
}: {
  albums: Album[]
  onEndReached?: () => void
}): ReactNode {
  const { navigate, toast } = useApp()
  const { enqueue, download } = useSongActions()
  const addToPlaylist = useAddToPlaylist()
  const openMenu = useContextMenu()

  const withSongs = async (
    album: Album,
    fn: (songs: NonNullable<Awaited<ReturnType<typeof api.getAlbum>>['song']>) => void
  ): Promise<void> => {
    try {
      const full = await api.getAlbum(album.id)
      if (full.song?.length) fn(full.song)
    } catch {
      toast(`Could not load “${album.name}”`)
    }
  }

  return (
    <div
      className="album-grid"
      onScroll={(e) => {
        const el = e.currentTarget
        if (onEndReached && el.scrollTop + el.clientHeight > el.scrollHeight - 400) onEndReached()
      }}
    >
      {albums.map((a) => (
        <div
          key={a.id}
          className="album-card"
          onClick={() => navigate({ name: 'album', id: a.id })}
          onContextMenu={(e) =>
            openMenu(e, [
              { label: 'Play', onClick: () => void withSongs(a, (s) => void player.play(s)) },
              { label: 'Add to Queue', onClick: () => void withSongs(a, enqueue) },
              { label: 'Add to Playlist…', onClick: () => void withSongs(a, addToPlaylist) },
              { label: 'Download', onClick: () => void withSongs(a, download) },
              { separator: true, label: '' },
              {
                label: 'Go to Artist',
                disabled: !a.artistId,
                onClick: () => a.artistId && navigate({ name: 'artist', id: a.artistId })
              }
            ])
          }
        >
          <div className="album-art">
            <Cover id={a.coverArt} size={300} />
            <button
              className="play-overlay"
              title="Play album"
              onClick={(e) => {
                e.stopPropagation()
                void withSongs(a, (s) => void player.play(s))
              }}
            >
              ▶
            </button>
          </div>
          <div className="album-name" title={a.name}>
            {a.name}
          </div>
          <div className="album-artist muted" title={a.artist}>
            {a.artist}
            {a.year ? ` · ${a.year}` : ''}
          </div>
        </div>
      ))}
    </div>
  )
}
