import { describe, expect, it, vi } from 'vitest'
import { PAGE_SIZE, allPages } from './paging'

/** A server holding `total` items that returns at most `cap` of them per request. */
function server(total: number, { cap = PAGE_SIZE, honorOffset = true } = {}) {
  const library = Array.from({ length: total }, (_, i) => ({ id: `s${i}` }))
  return vi.fn(async (count: number, offset: number) => {
    const from = honorOffset ? offset : 0
    return library.slice(from, from + Math.min(count, cap))
  })
}

describe('allPages', () => {
  it('pages past the 500-item request limit', async () => {
    const fetchPage = server(PAGE_SIZE * 2 + 7)
    const items = await allPages(fetchPage)
    expect(items).toHaveLength(PAGE_SIZE * 2 + 7)
    expect(new Set(items.map((s) => s.id)).size).toBe(items.length)
    expect(fetchPage.mock.calls).toEqual([
      [PAGE_SIZE, 0],
      [PAGE_SIZE, 500],
      [PAGE_SIZE, 1000],
      [PAGE_SIZE, 1007]
    ])
  })

  it('keeps going when the server caps its pages below the size asked for', async () => {
    const fetchPage = server(650, { cap: 200 })
    expect(await allPages(fetchPage)).toHaveLength(650)
    expect(fetchPage.mock.calls.map((c) => c[1])).toEqual([0, 200, 400, 600, 650])
  })

  it('stops when a server ignores the offset', async () => {
    const fetchPage = server(PAGE_SIZE * 2, { honorOffset: false })
    expect(await allPages(fetchPage)).toHaveLength(PAGE_SIZE)
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('returns nothing for an empty list', async () => {
    const fetchPage = server(0)
    expect(await allPages(fetchPage)).toEqual([])
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('fails as a whole when one page fails', async () => {
    const fetchPage = vi
      .fn<(count: number, offset: number) => Promise<{ id: string }[]>>()
      .mockResolvedValueOnce(Array.from({ length: PAGE_SIZE }, (_, i) => ({ id: `s${i}` })))
      .mockRejectedValueOnce(new Error('timed out'))
    await expect(allPages(fetchPage)).rejects.toThrow('timed out')
  })
})
