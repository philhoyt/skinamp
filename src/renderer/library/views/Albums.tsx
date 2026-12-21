import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Album, AlbumListType } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { AlbumGrid } from '../components/AlbumGrid'
import { ErrorBox, Loading } from '../components/common'

const TABS: { type: AlbumListType; label: string }[] = [
  { type: 'recent', label: 'Recently Played' },
  { type: 'newest', label: 'Recently Added' },
  { type: 'frequent', label: 'Most Played' },
  { type: 'highest', label: 'Top Rated' },
  { type: 'random', label: 'Random' },
  { type: 'alphabeticalByName', label: 'A–Z' },
  { type: 'alphabeticalByArtist', label: 'By Artist' }
]
const PAGE = 60

export function AlbumsView({ genre }: { genre?: string }): ReactNode {
  const [type, setType] = useState<AlbumListType>(genre ? 'alphabeticalByName' : 'newest')
  const [albums, setAlbums] = useState<Album[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const done = useRef(false)
  const busy = useRef(false)
  const generation = useRef(0)

  const load = useCallback(
    async (offset: number) => {
      if (busy.current || (offset > 0 && done.current)) return
      busy.current = true
      const gen = generation.current
      try {
        const page = await api.getAlbumList2(type, PAGE, offset, genre)
        if (gen !== generation.current) return
        done.current = page.length < PAGE
        setAlbums((prev) => (offset === 0 ? page : [...prev, ...page]))
      } catch (e) {
        if (gen === generation.current) setError(errorMessage(e))
      } finally {
        busy.current = false
        if (gen === generation.current) setLoading(false)
      }
    },
    [type, genre]
  )

  useEffect(() => {
    generation.current++
    busy.current = false
    done.current = false
    setAlbums([])
    setError(null)
    setLoading(true)
    void load(0)
  }, [load])

  return (
    <div className="page">
      {genre ? (
        <h1>{genre}</h1>
      ) : (
        <div className="tabs">
          {TABS.map((t) => (
            <button
              key={t.type}
              className={t.type === type ? 'active' : ''}
              onClick={() => setType(t.type)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {error && <ErrorBox error={error} onRetry={() => void load(0)} />}
      {loading && !albums.length ? (
        <Loading />
      ) : (
        <AlbumGrid albums={albums} onEndReached={() => void load(albums.length)} />
      )}
    </div>
  )
}
