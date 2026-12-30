import { createRoot } from 'react-dom/client'
import { LibraryProvider } from './library/context'
import { AlbumArt } from './library/AlbumArt'
import { Lyrics } from './library/Lyrics'
import { MediaLibrary } from './library/MediaLibrary'
import { PlayerActions } from './library/PlayerActions'
import './library/library.css'
import { installDiagnostics } from './diagnostics'
import { startPlayer } from './webamp-host'
import { ROOT_ID } from './webamp-internals'

installDiagnostics()

async function main(): Promise<void> {
  const player = await startPlayer(document.getElementById('app')!)
  // The Media Library lives inside #webamp so the skin's gen-window CSS applies to it.
  const host = document.createElement('div')
  host.id = 'ml-host'
  document.getElementById(ROOT_ID)!.appendChild(host)
  createRoot(host).render(
    <LibraryProvider player={player}>
      <MediaLibrary />
      <AlbumArt player={player} />
      <Lyrics player={player} />
      <PlayerActions />
    </LibraryProvider>
  )
  await player.layout.start()
}

main().catch((err) => {
  console.error('Player failed to start', err)
  void window.skinamp.player.ready()
})
