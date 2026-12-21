import { useCallback } from 'react'
import type { Song } from '@shared/subsonic-types'
import { api, errorMessage, player } from './api'
import type { MenuItem } from './components/ContextMenu'
import { useAddToPlaylist } from './components/PlaylistPicker'
import { useApp } from './state'

/** Common actions on songs, shared by every list in the library. */
export function useSongActions(): {
  play: (songs: Song[], index?: number) => void
  enqueue: (songs: Song[]) => void
  download: (songs: Song[]) => void
  menuFor: (songs: Song[], index: number, all: Song[], extra?: MenuItem[]) => MenuItem[]
} {
  const { toast, navigate, downloads } = useApp()
  const addToPlaylist = useAddToPlaylist()

  const play = useCallback((songs: Song[], index = 0) => void player.play(songs, index), [])
  const enqueue = useCallback(
    (songs: Song[]) => {
      void player.enqueue(songs)
      toast(`Queued ${songs.length} track${songs.length === 1 ? '' : 's'}`)
    },
    [toast]
  )
  const download = useCallback(
    (songs: Song[]) => {
      void window.skinamp.downloads.add(songs)
      toast(`Downloading ${songs.length} track${songs.length === 1 ? '' : 's'}`)
    },
    [toast]
  )

  const menuFor = useCallback(
    (songs: Song[], index: number, all: Song[], extra: MenuItem[] = []): MenuItem[] => {
      const song = songs[0]
      const isDownloaded = songs.every((s) => downloads.get(s.id)?.status === 'done')
      return [
        { label: 'Play', onClick: () => play(all, index) },
        { label: 'Play Only This', onClick: () => play(songs, 0) },
        { label: 'Add to Queue', onClick: () => enqueue(songs) },
        { label: 'Add to Playlist…', onClick: () => addToPlaylist(songs) },
        { separator: true, label: '' },
        isDownloaded
          ? {
              label: 'Remove Download',
              onClick: () => void window.skinamp.downloads.remove(songs.map((s) => s.id))
            }
          : { label: 'Download', onClick: () => download(songs) },
        { separator: true, label: '' },
        {
          label: 'Go to Album',
          disabled: !song?.albumId,
          onClick: () => song?.albumId && navigate({ name: 'album', id: song.albumId })
        },
        {
          label: 'Go to Artist',
          disabled: !song?.artistId,
          onClick: () => song?.artistId && navigate({ name: 'artist', id: song.artistId })
        },
        ...extra
      ]
    },
    [addToPlaylist, download, downloads, enqueue, navigate, play]
  )

  return { play, enqueue, download, menuFor }
}

export async function toggleStar(
  kind: 'id' | 'albumId' | 'artistId',
  id: string,
  starred: boolean
): Promise<string | null> {
  try {
    if (starred) await api.unstar({ [kind]: id })
    else await api.star({ [kind]: id })
    return null
  } catch (e) {
    return errorMessage(e)
  }
}
