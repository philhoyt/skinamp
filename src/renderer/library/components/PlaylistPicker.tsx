import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Playlist, Song } from '@shared/subsonic-types'
import { api, errorMessage } from '../api'
import { useApp } from '../state'

const PickerContext = createContext<(songs: Song[]) => void>(() => {})

export function useAddToPlaylist(): (songs: Song[]) => void {
  return useContext(PickerContext)
}

export function PlaylistPickerProvider({ children }: { children: ReactNode }): ReactNode {
  const [songs, setSongs] = useState<Song[] | null>(null)
  const open = useCallback((s: Song[]) => setSongs(s), [])
  return (
    <PickerContext.Provider value={open}>
      {children}
      {songs && <PlaylistPicker songs={songs} onClose={() => setSongs(null)} />}
    </PickerContext.Provider>
  )
}

function PlaylistPicker({ songs, onClose }: { songs: Song[]; onClose: () => void }): ReactNode {
  const { toast } = useApp()
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const ids = songs.map((s) => s.id)

  useEffect(() => {
    api.getPlaylists().then(setPlaylists, (e) => setError(errorMessage(e)))
  }, [])

  const addTo = async (p: Playlist): Promise<void> => {
    try {
      await api.updatePlaylist(p.id, { songIdToAdd: ids })
      toast(`Added ${ids.length} track${ids.length === 1 ? '' : 's'} to “${p.name}”`)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const create = async (): Promise<void> => {
    if (!name.trim()) return
    try {
      await api.createPlaylist(name.trim(), ids)
      toast(`Created “${name.trim()}”`)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Add to playlist"
      >
        <h2>
          Add {songs.length === 1 ? `“${songs[0]!.title}”` : `${songs.length} tracks`} to playlist
        </h2>
        {error && <p className="error">{error}</p>}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <input
            autoFocus
            placeholder="New playlist name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" disabled={!name.trim()}>
            Create
          </button>
        </form>
        <ul className="picker-list">
          {!playlists && !error && <li className="muted">Loading…</li>}
          {playlists?.map((p) => (
            <li key={p.id}>
              <button onClick={() => void addTo(p)}>
                {p.name} <span className="muted">({p.songCount ?? 0})</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
