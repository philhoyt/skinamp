/**
 * Gapless playback for Webamp.
 *
 * Webamp plays everything through one <audio> element, so each new track
 * starts with a load and an audible gap. This swaps that element for a pair:
 * while one plays, the other preloads the next track of the queue and starts
 * the moment the first one ends. Webamp then asks for that same track and is
 * handed the element that is already playing.
 *
 * It relies on Webamp 2.3.1 internals (`media._source`), so every step checks
 * what it needs and falls back to Webamp's normal playback if it is missing.
 */

/** Start preloading the next track this many seconds before the current one ends. */
export const PRELOAD_LEAD_S = 20
/** Arm the exact hand-over timer when this little of the track remains. */
const ARM_WINDOW_S = 0.5
/**
 * An element takes about this long to produce sound after play(), so the next
 * track is started this much before the current one ends. Measured on the
 * audio output: without it the change has about 13 ms of silence.
 */
const START_LEAD_MS = 12

/** The media events Webamp's source listens for on its audio element. */
const FORWARDED = ['suspend', 'durationchange', 'ended', 'timeupdate', 'error'] as const

interface ElementSourceLike {
  _audio: HTMLAudioElement
  _context: AudioContext
  _destination: AudioNode
  loadUrl(url: string): Promise<void>
  play(): Promise<void>
  _setStatus(status: string): void
}

export interface PlaylistSnapshot {
  trackOrder: number[]
  currentTrack: number | null
  shuffle: boolean
  repeat: boolean
  urlOf(id: number): string | undefined
}

/**
 * The URL Webamp will load when the current track ends, or null when that
 * can't be known (shuffle picks at random) or nothing follows.
 */
export function nextUrl(p: PlaylistSnapshot): string | null {
  if (p.shuffle || p.currentTrack === null) return null
  const index = p.trackOrder.indexOf(p.currentTrack)
  if (index < 0) return null
  let next = index + 1
  if (next >= p.trackOrder.length) {
    if (!p.repeat) return null
    next = 0
  }
  if (next === index) return null
  const id = p.trackOrder[next]
  return (id === undefined ? undefined : p.urlOf(id)) ?? null
}

export interface Gapless {
  /** Tells the engine which track follows the current one (null: none). */
  setNext(url: string | null): void
}

export function installGapless(
  media: unknown,
  /** Called with how long the next track had been playing when Webamp asked for it. */
  onHandOver?: (leadMs: number) => void
): Gapless | null {
  const source = (media as { _source?: Partial<ElementSourceLike> } | null)?._source
  if (
    !source?._audio ||
    !source._context ||
    !source._destination ||
    typeof source.loadUrl !== 'function' ||
    typeof source.play !== 'function' ||
    typeof source._setStatus !== 'function'
  ) {
    return null
  }
  const es = source as ElementSourceLike
  // Webamp's listeners stay on its original element, which from here on only
  // relays events from whichever of the pair is playing.
  const bus = es._audio

  const make = (): HTMLAudioElement => {
    const el = document.createElement('audio')
    el.crossOrigin = 'anonymous'
    el.preload = 'auto'
    es._context.createMediaElementSource(el).connect(es._destination)
    for (const type of FORWARDED) {
      el.addEventListener(type, () => {
        if (el === es._audio) bus.dispatchEvent(new Event(type))
      })
    }
    return el
  }
  let active = make()
  let standby = make()

  // Take over a track Webamp loaded before this was installed (a restored queue).
  const loaded = bus.getAttribute('src')
  if (loaded) {
    bus.removeAttribute('src')
    bus.load()
    active.src = loaded
  }
  es._audio = active

  let next: string | null = null
  let standbyUrl: string | null = null
  /** The standby element is already playing `standbyUrl`. */
  let started = false
  let startedAt = 0
  let timer: number | undefined

  const clearStandby = (): void => {
    window.clearTimeout(timer)
    timer = undefined
    started = false
    if (standbyUrl === null) return
    standbyUrl = null
    standby.pause()
    standby.removeAttribute('src')
    standby.load()
  }

  const startStandby = (): void => {
    window.clearTimeout(timer)
    timer = undefined
    if (started || standbyUrl === null || standbyUrl !== next) return
    // Not buffered enough to start cleanly: let Webamp load it the normal way.
    if (standby.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return
    started = true
    startedAt = performance.now()
    standby.currentTime = 0
    void standby.play().catch(() => (started = false))
  }

  const watch = (el: HTMLAudioElement): void => {
    el.addEventListener('timeupdate', () => {
      if (el !== active || el.paused || !Number.isFinite(el.duration)) return
      const remaining = el.duration - el.currentTime
      if (next && standbyUrl !== next && remaining <= PRELOAD_LEAD_S) {
        clearStandby()
        standbyUrl = next
        standby.src = next
        standby.load()
      }
      // 'ended' arrives a little late; a timer aimed at the real end is closer.
      if (remaining <= ARM_WINDOW_S && timer === undefined && !started && standbyUrl) {
        const untilEnd = (remaining * 1000) / (el.playbackRate || 1)
        timer = window.setTimeout(startStandby, Math.max(0, untilEnd - START_LEAD_MS))
      }
    })
    // Capture runs before the relay above, so the next track is already
    // playing when Webamp hears 'ended' and asks for it.
    el.addEventListener('ended', () => el === active && startStandby(), true)
    const disarm = (): void => {
      if (el !== active || started) return
      window.clearTimeout(timer)
      timer = undefined
    }
    el.addEventListener('pause', disarm)
    el.addEventListener('seeking', disarm)
  }
  watch(active)
  watch(standby)

  let handedOver = false
  es.loadUrl = async (url: string): Promise<void> => {
    if (standbyUrl !== null && url === standbyUrl) {
      const previous = active
      active = standby
      standby = previous
      es._audio = active
      handedOver = started
      if (started) onHandOver?.(performance.now() - startedAt)
      started = false
      standbyUrl = null
      window.clearTimeout(timer)
      timer = undefined
      previous.pause()
      previous.removeAttribute('src')
      previous.load()
      // Webamp reads the new track's duration on this event.
      bus.dispatchEvent(new Event('durationchange'))
      return
    }
    handedOver = false
    clearStandby()
    active.src = url
  }

  const play = es.play.bind(es)
  es.play = async (): Promise<void> => {
    if (handedOver) {
      // Already playing from the hand-over: Webamp's own play() would rewind it.
      handedOver = false
      es._setStatus('PLAYING')
      return
    }
    return play()
  }

  return {
    setNext(url) {
      if (url === next) return
      next = url
      if (standbyUrl !== null && standbyUrl !== url && !started) clearStandby()
    }
  }
}
