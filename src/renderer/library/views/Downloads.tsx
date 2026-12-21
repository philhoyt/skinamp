import { useEffect, useState, type ReactNode } from 'react'
import { useSongActions } from '../actions'
import { SongTable } from '../components/SongTable'
import { Empty, PageHeader } from '../components/common'
import { formatBytes } from '../format'
import { useApp } from '../state'

export function DownloadsView(): ReactNode {
  const { downloads, settings } = useApp()
  const { play } = useSongActions()
  const [usage, setUsage] = useState({ used: 0, limit: 0 })
  const entries = [...downloads.values()]
  const done = entries
    .filter((e) => e.status === 'done')
    .sort((a, b) =>
      `${a.song.artist}${a.song.album}${String(a.song.discNumber ?? 0)}${String(a.song.track ?? 0).padStart(3, '0')}`.localeCompare(
        `${b.song.artist}${b.song.album}${String(b.song.discNumber ?? 0)}${String(b.song.track ?? 0).padStart(3, '0')}`
      )
    )
  const active = entries.filter((e) => e.status === 'queued' || e.status === 'downloading')
  const failed = entries.filter((e) => e.status === 'error')
  const songs = done.map((e) => e.song)

  useEffect(() => {
    void window.skinamp.downloads.usage().then(setUsage)
  }, [downloads, settings.cacheLimitMB])

  return (
    <div className="page">
      <PageHeader
        title="Downloads"
        subtitle={
          <>
            {done.length} tracks · {formatBytes(usage.used)} of {formatBytes(usage.limit)} used
            <div className="usage-bar">
              <div
                style={{
                  width: `${Math.min(100, (usage.used / Math.max(1, usage.limit)) * 100)}%`
                }}
              />
            </div>
          </>
        }
        actions={
          <>
            <button className="primary" disabled={!songs.length} onClick={() => play(songs)}>
              ▶ Play All
            </button>
            <button
              disabled={!songs.length}
              onClick={() => play([...songs].sort(() => Math.random() - 0.5))}
            >
              Shuffle
            </button>
            {!!failed.length && (
              <button onClick={() => void window.skinamp.downloads.add(failed.map((f) => f.song))}>
                Retry {failed.length} failed
              </button>
            )}
            <button
              className="danger"
              disabled={!entries.length}
              onClick={() => {
                if (confirm('Delete all downloaded tracks from this computer?'))
                  void window.skinamp.downloads.clear()
              }}
            >
              Clear All
            </button>
          </>
        }
      />
      {!!active.length && (
        <ul className="progress-list">
          {active.slice(0, 50).map((e) => (
            <li key={e.songId}>
              <span>
                {e.song.artist} — {e.song.title}
              </span>
              <progress value={e.bytes} max={e.totalBytes || undefined} />
              <span className="muted">
                {e.status === 'queued' ? 'Queued' : formatBytes(e.bytes)}
              </span>
            </li>
          ))}
          {active.length > 50 && <li className="muted">…and {active.length - 50} more</li>}
        </ul>
      )}
      {!!failed.length && (
        <p className="error">
          {failed.length} download{failed.length === 1 ? '' : 's'} failed: {failed[0]?.error}
        </p>
      )}
      {songs.length ? (
        <SongTable songs={songs} />
      ) : (
        <Empty>
          {settings.offlineMode
            ? 'No downloaded tracks. Turn off offline mode to browse and download music.'
            : 'Nothing downloaded yet. Right-click a track or use “Download” on an album or playlist.'}
        </Empty>
      )}
    </div>
  )
}
