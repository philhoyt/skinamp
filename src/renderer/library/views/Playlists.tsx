import { useState, type ReactNode } from 'react'
import { api, errorMessage } from '../api'
import { useSongActions } from '../actions'
import { useContextMenu } from '../components/ContextMenu'
import { SongTable } from '../components/SongTable'
import { Cover, Empty, ErrorBox, Loading, PageHeader } from '../components/common'
import { formatDuration } from '../format'
import { useAsync } from '../hooks'
import { useApp } from '../state'

export function PlaylistsView(): ReactNode {
  const { navigate, toast } = useApp()
  const openMenu = useContextMenu()
  const { data, error, loading, reload } = useAsync(() => api.getPlaylists(), [])
  const [name, setName] = useState('')

  const create = async (): Promise<void> => {
    if (!name.trim()) return
    try {
      const p = await api.createPlaylist(name.trim())
      setName('')
      navigate({ name: 'playlist', id: p.id })
    } catch (e) {
      toast(errorMessage(e))
    }
  }

  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading) return <Loading />
  return (
    <div className="page">
      <h1>Playlists</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <input
          placeholder="New playlist name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" disabled={!name.trim()}>
          Create Playlist
        </button>
      </form>
      {!data?.length && <Empty>No playlists yet.</Empty>}
      <div className="album-grid">
        {data?.map((p) => (
          <div
            key={p.id}
            className="album-card"
            onClick={() => navigate({ name: 'playlist', id: p.id })}
            onContextMenu={(e) =>
              openMenu(e, [
                {
                  label: 'Delete Playlist',
                  onClick: async () => {
                    if (!confirm(`Delete playlist “${p.name}”? This cannot be undone.`)) return
                    await api.deletePlaylist(p.id).catch((err) => toast(errorMessage(err)))
                    reload()
                  }
                }
              ])
            }
          >
            <div className="album-art">
              <Cover id={p.coverArt} />
            </div>
            <div className="album-name">{p.name}</div>
            <div className="album-artist muted">
              {p.songCount ?? 0} tracks · {formatDuration(p.duration)}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PlaylistView({ id }: { id: string }): ReactNode {
  const { toast, back } = useApp()
  const { play, enqueue, download } = useSongActions()
  const { data: pl, error, loading, reload } = useAsync(() => api.getPlaylist(id), [id])
  const [editName, setEditName] = useState<string | null>(null)

  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (loading || !pl) return <Loading />
  const songs = pl.entry ?? []

  const rename = async (): Promise<void> => {
    const name = editName?.trim()
    setEditName(null)
    if (!name || name === pl.name) return
    await api.updatePlaylist(pl.id, { name }).catch((e) => toast(errorMessage(e)))
    reload()
  }

  const remove = async (): Promise<void> => {
    if (!confirm(`Delete playlist “${pl.name}”? This cannot be undone.`)) return
    try {
      await api.deletePlaylist(pl.id)
      back()
    } catch (e) {
      toast(errorMessage(e))
    }
  }

  return (
    <div className="page">
      <PageHeader
        title={pl.name}
        cover={<Cover id={pl.coverArt} size={400} className="header-cover" />}
        subtitle={`${songs.length} tracks · ${formatDuration(pl.duration)}${pl.comment ? ` · ${pl.comment}` : ''}`}
        actions={
          <>
            <button className="primary" onClick={() => play(songs)} disabled={!songs.length}>
              ▶ Play
            </button>
            <button
              onClick={() => play([...songs].sort(() => Math.random() - 0.5))}
              disabled={!songs.length}
            >
              Shuffle
            </button>
            <button onClick={() => enqueue(songs)} disabled={!songs.length}>
              Add to Queue
            </button>
            <button onClick={() => download(songs)} disabled={!songs.length}>
              Download
            </button>
            {editName === null ? (
              <button onClick={() => setEditName(pl.name)}>Rename</button>
            ) : (
              <form
                className="inline-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  void rename()
                }}
              >
                <input
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setEditName(null)}
                />
                <button type="submit">Save</button>
              </form>
            )}
            <button className="danger" onClick={() => void remove()}>
              Delete
            </button>
          </>
        }
      />
      {songs.length ? (
        <SongTable
          songs={songs}
          extraMenu={(_song, index) => [
            { separator: true, label: '' },
            {
              label: 'Remove from Playlist',
              onClick: async () => {
                await api
                  .updatePlaylist(pl.id, { songIndexToRemove: [index] })
                  .catch((e) => toast(errorMessage(e)))
                reload()
              }
            }
          ]}
        />
      ) : (
        <Empty>This playlist is empty. Right-click any song and choose “Add to Playlist…”.</Empty>
      )}
    </div>
  )
}
