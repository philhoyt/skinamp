import { useEffect, useState, type ReactNode } from 'react'
import type { Song } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { useLibrary } from '../context'
import { formatBytes } from '../format'
import { useAsync } from '../hooks'
import { listStatus, TrackFooter } from '../parts'
import { usePrompt } from '../Prompt'
import { TrackList } from '../TrackList'

function TracksPage({
  load,
  deps,
  empty,
  buttons
}: {
  load: () => Promise<Song[]>
  deps: unknown[]
  empty: string
  buttons?: (reload: () => void) => ReactNode
}): ReactNode {
  const data = useAsync(load, deps)
  const [selected, setSelected] = useState<Song[]>([])
  const songs = data.data ?? []
  return (
    <>
      <div className="ml-fill">
        <TrackList songs={songs} onSelectionChange={setSelected} empty={listStatus(data, empty)} />
      </div>
      <TrackFooter songs={songs} selected={selected}>
        {buttons?.(data.reload)}
      </TrackFooter>
    </>
  )
}

export function FavoritesView(): ReactNode {
  const { favoritesVersion } = useLibrary()
  return (
    <TracksPage
      load={async () => (await api.getStarred2()).song ?? []}
      deps={[favoritesVersion]}
      empty="No favorites yet. Right-click a track › Add to favorites."
      buttons={(reload) => <button onClick={reload}>Refresh</button>}
    />
  )
}

export function RandomView(): ReactNode {
  return (
    <TracksPage
      load={() => api.getRandomSongs(100)}
      deps={[]}
      empty="No songs"
      buttons={(reload) => <button onClick={reload}>New mix</button>}
    />
  )
}

/**
 * The same array for as long as it lists the same songs in the same order. The
 * playlist is read again whenever any playlist changes; a reload that brings
 * nothing new must not clear the list's selection.
 */
function useUnchanged(songs: Song[]): Song[] {
  const [kept, setKept] = useState(songs)
  const same = kept.length === songs.length && kept.every((s, i) => s.id === songs[i]?.id)
  if (!same) setKept(songs)
  return same ? kept : songs
}

export function PlaylistView({ id }: { id: string }): ReactNode {
  const { flash, playlistsChanged, playlistsVersion } = useLibrary()
  const { ask, confirm } = usePrompt()
  // Reloads when any playlist changes: tracks may have been added from elsewhere.
  const pl = useAsync(() => api.getPlaylist(id), [id, playlistsVersion])
  const [selected, setSelected] = useState<Song[]>([])
  // Keep the layout while loading; a different playlist's rows must not linger.
  const current = pl.data?.id === id ? pl.data : undefined
  const songs = useUnchanged(current?.entry ?? [])
  const name = current?.name ?? ''

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
      playlistsChanged()
    } catch (e) {
      flash(errorMessage(e))
    }
  }

  return (
    <>
      <div className="ml-fill">
        <TrackList
          songs={songs}
          onSelectionChange={setSelected}
          empty={
            current
              ? 'Empty playlist. Right-click tracks anywhere › Add to playlist.'
              : listStatus(pl, null)
          }
          extraMenu={(sel) => [
            { separator: true },
            {
              label: 'Remove from playlist',
              onClick: () =>
                void run(() =>
                  api.updatePlaylist(id, {
                    // Positions in the playlist (it may contain the same song twice).
                    songIndexToRemove: sel.map((s) => songs.indexOf(s)).filter((i) => i >= 0)
                  })
                )
            }
          ]}
        />
      </div>
      <TrackFooter songs={songs} selected={selected}>
        <button
          onClick={async () => {
            const next = await ask('Rename playlist:', name)
            if (next && next !== name) await run(() => api.updatePlaylist(id, { name: next }))
          }}
        >
          Rename
        </button>
        <button
          onClick={async () => {
            if (await confirm(`Delete playlist “${name}”?`)) {
              await run(() => api.deletePlaylist(id))
            }
          }}
        >
          Delete
        </button>
        <button onClick={() => void window.skinamp.downloads.add(songs)} disabled={!songs.length}>
          Download
        </button>
      </TrackFooter>
    </>
  )
}

export function DownloadsView(): ReactNode {
  const { downloads, settings } = useLibrary()
  const { confirm } = usePrompt()
  const [selected, setSelected] = useState<Song[]>([])
  const [usage, setUsage] = useState({ used: 0, limit: 0 })
  useEffect(() => {
    void window.skinamp.downloads.usage().then(setUsage)
  }, [downloads, settings.cacheLimitMB])

  const entries = [...downloads.values()]
  const done = entries.filter((e) => e.status === 'done').map((e) => e.song)
  const active = entries.filter((e) => e.status === 'queued' || e.status === 'downloading')
  const failed = entries.filter((e) => e.status === 'error')
  const current = active.find((e) => e.status === 'downloading')

  return (
    <>
      <div className="ml-infobar">
        {formatBytes(usage.used)} of {formatBytes(usage.limit)} used
        {active.length > 0 &&
          ` · downloading ${active.length}${current ? `: ${current.song.title} ${formatBytes(current.bytes)}` : ''}`}
        {failed.length > 0 && ` · ${failed.length} failed (${failed[0]?.error})`}
      </div>
      <div className="ml-fill">
        <TrackList
          songs={done}
          onSelectionChange={setSelected}
          empty="Nothing downloaded. Right-click tracks › Download for offline."
        />
      </div>
      <TrackFooter songs={done} selected={selected}>
        {failed.length > 0 && (
          <button onClick={() => void window.skinamp.downloads.add(failed.map((f) => f.song))}>
            Retry
          </button>
        )}
        <button
          disabled={!selected.length}
          onClick={() => void window.skinamp.downloads.remove(selected.map((s) => s.id))}
        >
          Remove
        </button>
        <button
          disabled={!entries.length}
          onClick={async () => {
            if (await confirm('Delete all downloaded tracks from this computer?'))
              void window.skinamp.downloads.clear()
          }}
        >
          Clear all
        </button>
      </TrackFooter>
    </>
  )
}
