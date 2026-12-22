import { useEffect, useRef, useState, type ReactNode } from 'react'
import { activeLine, pickLyrics, type Lyrics as LyricsData } from '@shared/lyrics'
import { useStore } from '../store'
import type { PlayerController } from '../webamp-host'
import { api, errorMessage } from './api'
import { useLibrary } from './context'
import { GenFrame } from './GenFrame'

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; lyrics: LyricsData }

/** How often the highlighted line follows the playback position. */
const TICK_MS = 200

/**
 * Lyrics for the current track in a skinned window. Synced lyrics highlight
 * and follow the line being sung; a click on a line seeks to it.
 */
export function Lyrics({ player }: { player: PlayerController }): ReactNode {
  const { settings } = useLibrary()
  const { song } = useStore(player.nowPlaying)
  const { open } = useStore(player.lyrics)
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const songId = song?.id

  useEffect(() => {
    if (!open || !songId) return setState({ kind: 'idle' })
    let stale = false
    setState({ kind: 'loading' })
    setActive(-1)
    api.getLyrics(songId).then(
      (sets) => {
        if (stale) return
        const lyrics = pickLyrics(sets)
        setState(lyrics ? { kind: 'ready', lyrics } : { kind: 'none' })
      },
      (err) => !stale && setState({ kind: 'error', message: errorMessage(err) })
    )
    return () => {
      stale = true
    }
  }, [open, songId])

  const lyrics = state.kind === 'ready' ? state.lyrics : null
  useEffect(() => {
    if (!lyrics?.synced) return
    const tick = (): void => setActive(activeLine(lyrics.lines, player.position() * 1000))
    tick()
    const timer = setInterval(tick, TICK_MS)
    return () => clearInterval(timer)
  }, [lyrics, player])

  // Keep the sung line in the middle of the window.
  useEffect(() => {
    const el = list.current?.children[active] as HTMLElement | undefined
    const box = list.current
    if (!el || !box) return
    box.scrollTo({
      top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2,
      behavior: 'smooth'
    })
  }, [active])

  return (
    <GenFrame
      id="lyrics-window"
      title="LYRICS"
      player={player}
      store={player.lyrics}
      zoom={1 / settings.uiScale}
      min={{ width: 150, height: 116 }}
      contentClassName="lyrics-content"
    >
      {lyrics ? (
        <div className="lyrics-lines" ref={list}>
          {lyrics.lines.map((line, i) => (
            <div
              key={i}
              className={`lyrics-line${i === active ? ' active' : ''}${lyrics.synced ? ' synced' : ''}`}
              onClick={lyrics.synced ? () => player.seek((line.start ?? 0) / 1000) : undefined}
            >
              {line.value || '\u00a0'}
            </div>
          ))}
        </div>
      ) : (
        <div className="lyrics-empty">{message(state, !!song)}</div>
      )}
    </GenFrame>
  )
}

function message(state: State, hasSong: boolean): string {
  if (!hasSong) return 'Nothing playing'
  if (state.kind === 'error') return state.message
  if (state.kind === 'none') return 'No lyrics for this track'
  return 'Loading…'
}
