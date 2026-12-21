import type { ReactNode } from 'react'
import { api } from '../api'
import { AlbumGrid } from '../components/AlbumGrid'
import { SongTable } from '../components/SongTable'
import { Empty, ErrorBox, Loading } from '../components/common'
import { useAsync, useDebounced } from '../hooks'
import { useApp } from '../state'

export function SearchView({ query }: { query: string }): ReactNode {
  const q = useDebounced(query, 300)
  const { navigate } = useApp()
  const { data, error, loading, reload } = useAsync(() => api.search3(q), [q])
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading && !data) return <Loading />
  const r = data ?? {}
  if (!r.artist?.length && !r.album?.length && !r.song?.length)
    return <Empty>No results for “{q}”.</Empty>
  return (
    <div className="page search-page">
      <h1>Results for “{q}”</h1>
      {!!r.artist?.length && (
        <section>
          <h2>Artists</h2>
          <div className="chip-grid">
            {r.artist.map((a) => (
              <button
                key={a.id}
                className="chip"
                onClick={() => navigate({ name: 'artist', id: a.id })}
              >
                <strong>{a.name}</strong>
                <span className="muted">{a.albumCount ?? 0} albums</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {!!r.album?.length && (
        <section>
          <h2>Albums</h2>
          <AlbumGrid albums={r.album} />
        </section>
      )}
      {!!r.song?.length && (
        <section className="grow">
          <h2>Songs</h2>
          <SongTable songs={r.song} />
        </section>
      )}
    </div>
  )
}
