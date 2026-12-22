import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {}, screen: {}, shell: {}, app: {} }))

const { hitTest, snapToArea } = await import('./windows')

describe('hitTest', () => {
  const bounds = { x: 100, y: 50, width: 825, height: 464 }
  const rects = [
    { x: 0, y: 0, width: 275, height: 464 },
    { x: 275, y: 0, width: 550, height: 348 }
  ]

  it('hits a Winamp window', () => {
    expect(hitTest({ x: 110, y: 60 }, bounds, rects)).toBe(true)
    expect(hitTest({ x: 500, y: 300 }, bounds, rects)).toBe(true)
  })

  it('misses the transparent gap under the library', () => {
    expect(hitTest({ x: 500, y: 450 }, bounds, rects)).toBe(false)
  })

  it('misses outside the window', () => {
    expect(hitTest({ x: 50, y: 60 }, bounds, rects)).toBe(false)
  })
})

describe('snapToArea', () => {
  const area = { x: 0, y: 25, width: 1500, height: 900 }
  it('snaps near edges', () => {
    expect(snapToArea({ x: 6, y: 30, width: 275, height: 116 }, area)).toEqual({ x: 0, y: 25 })
  })
  it('leaves positions away from edges', () => {
    expect(snapToArea({ x: 300, y: 300, width: 275, height: 116 }, area)).toEqual({
      x: 300,
      y: 300
    })
  })
})
