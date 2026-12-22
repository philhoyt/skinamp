import { describe, expect, it } from 'vitest'
import { navigate } from './keys'

describe('navigate', () => {
  it('moves and clamps', () => {
    expect(navigate('ArrowDown', -1, 5, 3)).toBe(0)
    expect(navigate('ArrowDown', 4, 5, 3)).toBe(4)
    expect(navigate('ArrowUp', 0, 5, 3)).toBe(0)
    expect(navigate('ArrowUp', -1, 5, 3)).toBe(0)
  })
  it('pages and jumps', () => {
    expect(navigate('PageDown', 0, 10, 3)).toBe(3)
    expect(navigate('PageUp', 2, 10, 3)).toBe(0)
    expect(navigate('Home', 7, 10, 3)).toBe(0)
    expect(navigate('End', 0, 10, 3)).toBe(9)
  })
  it('ignores other keys and empty lists', () => {
    expect(navigate('a', 0, 10, 3)).toBeNull()
    expect(navigate('ArrowDown', 0, 0, 3)).toBeNull()
  })
})
