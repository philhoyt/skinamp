import { useMemo, useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Artist } from '@shared/subsonic-types'
import { api } from '../api'
import { ErrorBox, Loading } from '../components/common'
import { useAsync } from '../hooks'
import { useApp } from '../state'

type Row = { kind: 'letter'; name: string } | { kind: 'artist'; artist: Artist }

export function ArtistsView(): ReactNode {
  const { navigate } = useApp()
  const { data, error, loading, reload } = useAsync(() => api.getArtists(), [])
  const scrollRef = useRef<HTMLDivElement>(null)

  const rows = useMemo<Row[]>(
    () =>
      (data ?? []).flatMap((idx) => [
        { kind: 'letter' as const, name: idx.name },
        ...(idx.artist ?? []).map((artist) => ({ kind: 'artist' as const, artist }))
      ]),
    [data]
  )
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'letter' ? 36 : 32),
    overscan: 15
  })

  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading) return <Loading />

  return (
    <div className="page">
      <h1>Artists</h1>
      <div className="letters">
        {(data ?? []).map((idx) => (
          <button
            key={idx.name}
            onClick={() =>
              virtualizer.scrollToIndex(
                rows.findIndex((r) => r.kind === 'letter' && r.name === idx.name),
                { align: 'start' }
              )
            }
          >
            {idx.name}
          </button>
        ))}
      </div>
      <div className="list-scroll" ref={scrollRef}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = rows[v.index]!
            return (
              <div
                key={v.key}
                className={row.kind === 'letter' ? 'letter-row' : 'artist-row'}
                style={{ transform: `translateY(${v.start}px)`, height: v.size }}
                onClick={() =>
                  row.kind === 'artist' && navigate({ name: 'artist', id: row.artist.id })
                }
              >
                {row.kind === 'letter' ? (
                  row.name
                ) : (
                  <>
                    <span>
                      {row.artist.starred ? '♥ ' : ''}
                      {row.artist.name}
                    </span>
                    <span className="muted">{row.artist.albumCount ?? 0} albums</span>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
