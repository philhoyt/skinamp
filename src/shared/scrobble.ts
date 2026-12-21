/** Last.fm-style scrobble rule: tracks over 30 s count after half their length or 4 minutes. */
export const MIN_SCROBBLE_DURATION = 30
export const MAX_SCROBBLE_WAIT = 240

export function scrobbleThreshold(durationSeconds: number | undefined): number | null {
  if (
    durationSeconds !== undefined &&
    durationSeconds > 0 &&
    durationSeconds < MIN_SCROBBLE_DURATION
  ) {
    return null
  }
  if (!durationSeconds || durationSeconds <= 0) return MAX_SCROBBLE_WAIT
  return Math.min(durationSeconds / 2, MAX_SCROBBLE_WAIT)
}

/** Counts seconds actually listened, so seeking ahead does not trigger a scrobble. */
export class ScrobbleTracker {
  private songId: string | null = null
  private listened = 0
  private threshold: number | null = null
  private submitted = false
  startedAt = 0

  start(songId: string, durationSeconds: number | undefined, now = Date.now()): void {
    this.songId = songId
    this.listened = 0
    this.threshold = scrobbleThreshold(durationSeconds)
    this.submitted = false
    this.startedAt = now
  }

  /** Adds listened time; returns the song id once when the threshold is crossed. */
  tick(seconds: number): string | null {
    if (!this.songId || this.submitted || this.threshold === null) return null
    this.listened += seconds
    if (this.listened >= this.threshold) {
      this.submitted = true
      return this.songId
    }
    return null
  }

  get current(): string | null {
    return this.songId
  }
}
