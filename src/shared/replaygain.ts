import type { ReplayGainMode } from './ipc'
import type { ReplayGain } from './subsonic-types'

/**
 * Linear volume factor for a track. Album mode falls back to the track tag and
 * the other way round; a track without tags plays unchanged. The factor never
 * pushes the track's peak above full scale, so boosted quiet tracks don't clip.
 */
export function replayGainFactor(mode: ReplayGainMode, tags: ReplayGain | undefined): number {
  if (mode === 'off' || !tags) return 1
  const album = mode === 'album'
  const db = album ? (tags.albumGain ?? tags.trackGain) : (tags.trackGain ?? tags.albumGain)
  if (typeof db !== 'number' || !Number.isFinite(db)) return 1
  const peak = album ? (tags.albumPeak ?? tags.trackPeak) : (tags.trackPeak ?? tags.albumPeak)
  const factor = Math.pow(10, db / 20)
  if (typeof peak === 'number' && peak > 0 && factor * peak > 1) return 1 / peak
  return factor
}

/** Subsonic stream parameters for a bitrate cap; none for the original file. */
export function transcodeParams(maxBitrate: number): Record<string, string | number> {
  if (!(maxBitrate > 0)) return {}
  // MP3 with an estimated length keeps the seek bar and duration working.
  return { maxBitRate: maxBitrate, format: 'mp3', estimateContentLength: 'true' }
}
