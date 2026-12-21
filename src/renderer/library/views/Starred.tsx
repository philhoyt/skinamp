import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { useSongActions } from '../actions'
import { AlbumGrid } from '../components/AlbumGrid'
import { SongTable } from '../components/SongTable'
import { Empty, ErrorBox, Loading, PageHeader } from '../components/common'
import { useAsync } from '../hooks'
import { useApp } from '../state'

type Tab = 'song' | 'album' | 'artist'

export function StarredView(): ReactNode {
  const [tab, setTab] = useState<Tab>('song')
  const { navigate } = useApp()
  const { play, enqueue, download } = useSongActions()
  const { data, error, loading, reload } = useAsync(() => api.getStarred2(), [])
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading) return <Loading />
  const songs = data?.song ?? []
  return (
    <div className="page">
      <PageHeader
        title="Favorites"
        actions={
          tab === 'song' && songs.length ? (
            <>
              <button className="primary" onClick={() => play(songs)}>
                ▶ Play
              </button>
              <button onClick={() => play([...songs].sort(() => Math.random() - 0.5))}>
                Shuffle
              </button>
              <button onClick={() => enqueue(songs)}>Add to Queue</button>
              <button onClick={() => download(songs)}>Download</button>
            </>
          ) : undefined
        }
      />
      <div className="tabs">
        {(['song', 'album', 'artist'] as Tab[]).map((t) => (
          <button key={t} className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'song'
              ? `Songs (${songs.length})`
              : t === 'album'
                ? `Albums (${data?.album?.length ?? 0})`
                : `Artists (${data?.artist?.length ?? 0})`}
          </button>
        ))}
      </div>
      {tab === 'song' &&
        (songs.length ? (
          <SongTable songs={songs} />
        ) : (
          <Empty>No favorite songs yet. Click ♡ on any track.</Empty>
        ))}
      {tab === 'album' && <AlbumGrid albums={data?.album ?? []} />}
      {tab === 'artist' && (
        <div className="chip-grid">
          {(data?.artist ?? []).map((a) => (
            <button
              key={a.id}
              className="chip"
              onClick={() => navigate({ name: 'artist', id: a.id })}
            >
              <strong>{a.name}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
