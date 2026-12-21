import { useState, type ReactNode } from 'react'
import { api } from '../api'
import { useSongActions } from '../actions'
import { ErrorBox, Loading } from '../components/common'
import { useAsync } from '../hooks'
import { useApp } from '../state'
import { AlbumsView } from './Albums'

export function GenresView(): ReactNode {
  const { navigate } = useApp()
  const { data, error, loading, reload } = useAsync(() => api.getGenres(), [])
  const [filter, setFilter] = useState('')
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading) return <Loading />
  const genres = (data ?? [])
    .filter((g) => g.value.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (b.songCount ?? 0) - (a.songCount ?? 0))
  return (
    <div className="page">
      <h1>Genres</h1>
      <input
        className="filter"
        placeholder="Filter genres"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="chip-grid">
        {genres.map((g) => (
          <button
            key={g.value}
            className="chip"
            onClick={() => navigate({ name: 'genre', genre: g.value })}
          >
            <strong>{g.value}</strong>
            <span className="muted">
              {g.albumCount ?? 0} albums · {g.songCount ?? 0} songs
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function GenreView({ genre }: { genre: string }): ReactNode {
  const { play } = useSongActions()
  const { toast } = useApp()
  return (
    <div className="page">
      <div className="row">
        <button
          className="primary"
          onClick={async () => {
            const songs = await api.getRandomSongs(100, genre)
            if (songs.length) play(songs)
            else toast('No songs in this genre')
          }}
        >
          ▶ Play Random {genre}
        </button>
      </div>
      <AlbumsView genre={genre} />
    </div>
  )
}
