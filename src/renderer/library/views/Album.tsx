import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { toggleStar, useSongActions } from '../actions'
import { useAddToPlaylist } from '../components/PlaylistPicker'
import { SongTable } from '../components/SongTable'
import { Cover, ErrorBox, Heart, Loading, PageHeader } from '../components/common'
import { formatDuration } from '../format'
import { useAsync } from '../hooks'
import { useApp } from '../state'

export function AlbumView({ id }: { id: string }): ReactNode {
  const { navigate, toast } = useApp()
  const { play, enqueue, download } = useSongActions()
  const addToPlaylist = useAddToPlaylist()
  const { data: album, error, loading, reload } = useAsync(() => api.getAlbum(id), [id])
  const [starred, setStarred] = useState<boolean | null>(null)

  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading || !album) return <Loading />
  const songs = album.song ?? []
  const isStarred = starred ?? !!album.starred

  return (
    <div className="page">
      <PageHeader
        title={album.name}
        cover={<Cover id={album.coverArt} size={400} className="header-cover" />}
        subtitle={
          <>
            {album.artistId ? (
              <a onClick={() => navigate({ name: 'artist', id: album.artistId! })}>
                {album.artist}
              </a>
            ) : (
              album.artist
            )}
            {album.year ? ` · ${album.year}` : ''}
            {album.genre ? ` · ${album.genre}` : ''} · {songs.length} tracks ·{' '}
            {formatDuration(album.duration)}
          </>
        }
        actions={
          <>
            <button className="primary" onClick={() => play(songs)}>
              ▶ Play
            </button>
            <button onClick={() => play([...songs].sort(() => Math.random() - 0.5))}>
              Shuffle
            </button>
            <button onClick={() => enqueue(songs)}>Add to Queue</button>
            <button onClick={() => addToPlaylist(songs)}>Add to Playlist</button>
            <button onClick={() => download(songs)}>Download</button>
            <Heart
              on={isStarred}
              onToggle={async () => {
                setStarred(!isStarred)
                const err = await toggleStar('albumId', album.id, isStarred)
                if (err) {
                  setStarred(isStarred)
                  toast(err)
                }
              }}
            />
          </>
        }
      />
      <SongTable songs={songs} showAlbum={false} showTrackNumber />
    </div>
  )
}
