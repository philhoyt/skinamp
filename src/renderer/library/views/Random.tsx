import type { ReactNode } from 'react'
import { api } from '../api'
import { useSongActions } from '../actions'
import { SongTable } from '../components/SongTable'
import { ErrorBox, Loading, PageHeader } from '../components/common'
import { useAsync } from '../hooks'

export function RandomView(): ReactNode {
  const { play, enqueue } = useSongActions()
  const { data, error, loading, reload } = useAsync(() => api.getRandomSongs(100), [])
  if (error) return <ErrorBox error={error} onRetry={reload} />
  const songs = data ?? []
  return (
    <div className="page">
      <PageHeader
        title="Random Mix"
        subtitle="100 random tracks from your library"
        actions={
          <>
            <button className="primary" onClick={() => play(songs)} disabled={!songs.length}>
              ▶ Play
            </button>
            <button onClick={() => enqueue(songs)} disabled={!songs.length}>
              Add to Queue
            </button>
            <button onClick={reload}>↻ New Mix</button>
          </>
        }
      />
      {loading ? <Loading /> : <SongTable songs={songs} />}
    </div>
  )
}
