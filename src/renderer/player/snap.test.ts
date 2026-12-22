import { describe, expect, it } from 'vitest'
import { snapBox, snapEdges } from './snap'

const main = { x: 0, y: 0, width: 275, height: 116 }

describe('snapBox', () => {
  it('docks a window against a neighbour it nearly touches', () => {
    const lib = { x: 285, y: 6, width: 300, height: 200 }
    expect(snapBox(lib, [main])).toMatchObject({ x: 275, y: 0 })
  })

  it('docks below and lines up left edges', () => {
    const art = { x: 9, y: 125, width: 275, height: 290 }
    expect(snapBox(art, [main])).toMatchObject({ x: 0, y: 116 })
  })

  it('ignores edges of windows far away on the other axis', () => {
    const far = { x: 280, y: 600, width: 300, height: 200 }
    expect(snapBox(far, [main])).toMatchObject({ x: 280, y: 600 })
  })

  it('leaves a window alone outside the snap distance', () => {
    const lib = { x: 300, y: 40, width: 300, height: 200 }
    expect(snapBox(lib, [main])).toMatchObject({ x: 300, y: 40 })
  })

  it('snaps to screen edges on free axes', () => {
    const w = { x: 1270, y: 8, width: 300, height: 200 }
    expect(snapBox(w, [], { width: 1580, height: 900 })).toMatchObject({ x: 1280, y: 0 })
  })
})

describe('snapEdges', () => {
  const eq = { x: 550, y: 348, width: 275, height: 116 }

  it('catches the right edge on a neighbour edge line', () => {
    const lib = { x: 275, y: 0, width: 282, height: 340 }
    expect(snapEdges(lib, [eq])).toEqual({ right: 550, bottom: 348 })
  })

  it('picks the nearest line when several are in reach', () => {
    const lib = { x: 0, y: 0, width: 560, height: 100 }
    const a = { x: 548, y: 0, width: 10, height: 50 }
    const b = { x: 561, y: 0, width: 10, height: 50 }
    expect(snapEdges(lib, [a, b]).right).toBe(561)
  })

  it('leaves edges free out of reach and catches the screen edge', () => {
    const lib = { x: 0, y: 0, width: 1250, height: 500 }
    expect(snapEdges(lib, [eq], { width: 1260, height: 900 })).toEqual({
      right: 1260,
      bottom: undefined
    })
  })
})
