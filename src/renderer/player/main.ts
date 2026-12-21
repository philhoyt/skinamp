import { startPlayer } from './webamp-host'

startPlayer(document.getElementById('app')!).catch((err) => {
  console.error('Player failed to start', err)
})
