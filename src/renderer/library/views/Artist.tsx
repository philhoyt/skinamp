import { useState, type ReactNode } from 'react'
import type { Song } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { toggleStar, useSongActions } from '../actions'
import { AlbumGrid } from '../components/AlbumGrid'
import { Cover, ErrorBox, Heart, Loading, PageHeader } from '../components/common'
import { useAsync } from '../hooks'
import { useApp } from '../state'

export function ArtistView({ id }: { id: string }): ReactNode {
  const { toast } = useApp()
  const { play, enqueue, download } = useSongActions()
  const { data: artist, error, loading, reload } = useAsync(() => api.getArtist(id), [id])
  const [starred, setStarred] = useState<boolean | null>(null)

  const allSongs = async (): Promise<Song[]> => {
    try {
      const albums = await Promise.all((artist?.album ?? []).map((a) => api.getAlbum(a.id)))
      return albums.flatMap((a) => a.song ?? [])
    } catch (e) {
      toast(errorMessage(e))
      return []
    }
  }

  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading || !artist) return <Loading />
  const isStarred = starred ?? !!artist.starred

  return (
    <div className="page">
      <PageHeader
        title={artist.name}
        cover={<Cover id={artist.coverArt} size={400} className="header-cover round" />}
        subtitle={`${artist.album?.length ?? 0} albums`}
        actions={
          <>
            <button className="primary" onClick={async () => play(await allSongs())}>
              ▶ Play All
            </button>
            <button onClick={async () => play((await allSongs()).sort(() => Math.random() - 0.5))}>
              Shuffle
            </button>
            <button onClick={async () => enqueue(await allSongs())}>Add to Queue</button>
            <button onClick={async () => download(await allSongs())}>Download All</button>
            <Heart
              on={isStarred}
              onToggle={async () => {
                setStarred(!isStarred)
                const err = await toggleStar('artistId', artist.id, isStarred)
                if (err) {
                  setStarred(isStarred)
                  toast(err)
                }
              }}
            />
          </>
        }
      />
      <AlbumGrid albums={artist.album ?? []} />
    </div>
  )
}
