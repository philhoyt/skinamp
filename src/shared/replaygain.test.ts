import { describe, expect, it } from 'vitest'
import { replayGainFactor, transcodeParams } from './replaygain'

describe('replayGainFactor', () => {
  const tags = { trackGain: -6, albumGain: -3, trackPeak: 0.9, albumPeak: 0.95 }

  it('is 1 when off or untagged', () => {
    expect(replayGainFactor('off', tags)).toBe(1)
    expect(replayGainFactor('track', undefined)).toBe(1)
    expect(replayGainFactor('track', {})).toBe(1)
  })

  it('uses the track or album gain', () => {
    expect(replayGainFactor('track', tags)).toBeCloseTo(0.501, 3)
    expect(replayGainFactor('album', tags)).toBeCloseTo(0.708, 3)
  })

  it('falls back to the other tag', () => {
    expect(replayGainFactor('album', { trackGain: -6 })).toBeCloseTo(0.501, 3)
  })

  it('limits a boost so the peak stays at full scale', () => {
    expect(replayGainFactor('track', { trackGain: 6, trackPeak: 0.8 })).toBeCloseTo(1.25, 5)
    expect(replayGainFactor('track', { trackGain: 6, trackPeak: 0.25 })).toBeCloseTo(1.995, 3)
  })
})

describe('transcodeParams', () => {
  it('sends nothing for the original file', () => {
    expect(transcodeParams(0)).toEqual({})
  })
  it('caps the bitrate as MP3', () => {
    expect(transcodeParams(192)).toEqual({
      maxBitRate: 192,
      format: 'mp3',
      estimateContentLength: 'true'
    })
  })
})
