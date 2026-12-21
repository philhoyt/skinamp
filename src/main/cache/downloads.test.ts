import { describe, expect, it } from 'vitest'
import type { DownloadEntry } from '@shared/ipc'
import { safeFileName, selectEvictions } from './downloads'

const entry = (songId: string, bytes: number, lastAccess: number): DownloadEntry => ({
  songId,
  song: { id: songId, title: songId },
  status: 'done',
  bytes,
  totalBytes: bytes,
  lastAccess
})

describe('selectEvictions', () => {
  it('evicts least recently used until under limit', () => {
    const list = [entry('a', 50, 3), entry('b', 50, 1), entry('c', 50, 2)]
    expect(selectEvictions(list, 100)).toEqual(['b'])
    expect(selectEvictions(list, 40)).toEqual(['b', 'c', 'a'])
  })
  it('skips protected ids', () => {
    const list = [entry('a', 50, 1), entry('b', 50, 2)]
    expect(selectEvictions(list, 50, new Set(['a']))).toEqual(['b'])
  })
  it('ignores entries that are not done', () => {
    const q = { ...entry('q', 500, 0), status: 'queued' as const }
    expect(selectEvictions([q, entry('a', 10, 1)], 20)).toEqual([])
  })
})

describe('safeFileName', () => {
  it('strips path characters', () => expect(safeFileName('../x/y', 'mp3')).toBe('___x_y.mp3'))
  it('defaults the extension', () => expect(safeFileName('abc')).toBe('abc.bin'))
})
