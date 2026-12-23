import type { ReactNode } from 'react'
import type { MenuItem } from './Menu'

const STARS = [1, 2, 3, 4, 5]

/** Five clickable stars. Clicking the current rating clears it. */
export function RatingStars({
  value,
  onRate
}: {
  value: number
  onRate: (value: number) => void
}): ReactNode {
  return (
    <span className="ml-rating">
      {STARS.map((n) => (
        <span
          key={n}
          className={n <= value ? 'on' : ''}
          // Keep the click from changing the row selection.
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onRate(n === value ? 0 : n)}
        >
          ★
        </span>
      ))}
    </span>
  )
}

/** A "Rate" submenu. `current` ticks the matching entry; pass null for a mixed selection. */
export function rateMenu(current: number | null, onRate: (value: number) => void): MenuItem {
  return {
    label: 'Rate',
    submenu: [5, 4, 3, 2, 1, 0].map((n) => ({
      label: n ? '★'.repeat(n) : 'No rating',
      checked: current === n,
      onClick: () => onRate(n)
    }))
  }
}
