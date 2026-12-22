import { describe, expect, it } from 'vitest'
import { formatBytes, formatDuration } from './format'

describe('formatDuration', () => {
  it('formats minutes', () => expect(formatDuration(185)).toBe('3:05'))
  it('formats hours', () => expect(formatDuration(3725)).toBe('1:02:05'))
  it('handles missing', () => expect(formatDuration(undefined)).toBe('--:--'))
})

describe('formatBytes', () => {
  it('formats MB', () => expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB'))
  it('formats GB', () => expect(formatBytes(12 * 1024 ** 3)).toBe('12 GB'))
})
