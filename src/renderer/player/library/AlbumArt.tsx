import { useState, type ReactNode } from 'react'
import { naviUrl } from '@shared/ipc'
import { useStore } from '../store'
import type { PlayerController } from '../webamp-host'
import { useLibrary } from './context'
import { GenFrame } from './GenFrame'

/**
 * Winamp's Album Art window: the current track's cover in a skinned frame.
 * Like the library it stays at normal size when the player is scaled up; it
 * docks and snaps like the other windows.
 */
export function AlbumArt({ player }: { player: PlayerController }): ReactNode {
  const { settings } = useLibrary()
  const { song } = useStore(player.nowPlaying)
  const [failed, setFailed] = useState<string | null>(null)
  const cover = song?.coverArt ?? song?.albumId
  const src = cover ? naviUrl.cover(cover, 600) : null

  return (
    <GenFrame
      id="art-window"
      title="ALBUM ART"
      player={player}
      store={player.albumArt}
      zoom={1 / settings.uiScale}
      min={{ width: 125, height: 140 }}
      square
      contentClassName="art-content"
    >
      {src && failed !== src ? (
        <img
          key={src}
          src={src}
          alt={song ? `${song.album ?? ''} cover` : ''}
          draggable={false}
          onError={() => setFailed(src)}
          onDoubleClick={() => player.library.set((l) => ({ ...l, open: true }))}
        />
      ) : (
        <div className="art-empty">{song ? 'No album art' : 'Nothing playing'}</div>
      )}
    </GenFrame>
  )
}
