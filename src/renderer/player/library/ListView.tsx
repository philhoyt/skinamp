import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

export interface Column<T> {
  key: string
  label: string
  /** CSS grid track, e.g. "2fr" or "48px". */
  width: string
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number
  align?: 'left' | 'right' | 'center'
}

interface Props<T> {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T, index: number) => string
  /** Double-click / Enter. Receives the rows in display order and the activated index. */
  onActivate?: (rows: T[], index: number) => void
  onSelectionChange?: (selected: T[]) => void
  onContextMenu?: (e: React.MouseEvent, selected: T[], rows: T[], index: number) => void
  isCurrent?: (row: T) => boolean
  empty?: ReactNode
  /** Single selection only (filter panes in the Library view). */
  single?: boolean
}

const ROW = 15

/** Winamp Media Library list: column headers, sorting, multi-select, virtualized rows. */
export function ListView<T>({
  rows,
  columns,
  rowKey,
  onActivate,
  onSelectionChange,
  onContextMenu,
  isCurrent,
  empty,
  single
}: Props<T>): ReactNode {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const col = columns.find((c) => c.key === sort.key)
    if (!col?.sortValue) return rows
    const get = col.sortValue
    return [...rows].sort((a, b) => {
      const va = get(a)
      const vb = get(b)
      const r =
        typeof va === 'number' && typeof vb === 'number'
          ? va - vb
          : String(va).localeCompare(String(vb), undefined, { sensitivity: 'base', numeric: true })
      return r * sort.dir
    })
  }, [rows, columns, sort])

  // New data: clear the selection.
  useEffect(() => {
    setSelected(new Set())
    setAnchor(null)
  }, [rows])

  const selectedRows = (set: Set<number>): T[] =>
    [...set]
      .sort((a, b) => a - b)
      .map((i) => sorted[i]!)
      .filter(Boolean)

  const changeSelection = (set: Set<number>, a: number | null): void => {
    setSelected(set)
    setAnchor(a)
    onSelectionChange?.(selectedRows(set))
  }

  const virtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 20
  })

  const click = (e: React.MouseEvent, i: number): void => {
    if (single) return changeSelection(new Set([i]), i)
    if (e.shiftKey && anchor !== null) {
      const set = new Set<number>()
      for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) set.add(k)
      return changeSelection(set, anchor)
    }
    if (e.metaKey || e.ctrlKey) {
      const set = new Set(selected)
      if (set.has(i)) set.delete(i)
      else set.add(i)
      return changeSelection(set, i)
    }
    changeSelection(new Set([i]), i)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const last = anchor ?? -1
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = Math.max(0, Math.min(sorted.length - 1, last + (e.key === 'ArrowDown' ? 1 : -1)))
      changeSelection(new Set([next]), next)
      virtualizer.scrollToIndex(next)
    } else if (e.key === 'Enter' && last >= 0) {
      onActivate?.(sorted, last)
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'a' && !single) {
      changeSelection(new Set(sorted.map((_, i) => i)), 0)
    } else return
    e.preventDefault()
  }

  const template = columns.map((c) => c.width).join(' ')

  return (
    <div className="ml-list">
      <div className="ml-list-head" style={{ gridTemplateColumns: template }}>
        {columns.map((c) => (
          <div
            key={c.key}
            className={`ml-col-head ${c.align ?? ''}`}
            onClick={() =>
              c.sortValue &&
              setSort((s) =>
                s?.key === c.key
                  ? s.dir === 1
                    ? { key: c.key, dir: -1 }
                    : null
                  : { key: c.key, dir: 1 }
              )
            }
          >
            {c.label}
            {sort?.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
          </div>
        ))}
      </div>
      <div className="ml-list-body" ref={scrollRef} tabIndex={0} onKeyDown={onKeyDown}>
        {!sorted.length && empty && <div className="ml-empty">{empty}</div>}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = sorted[v.index]!
            return (
              <div
                key={rowKey(row, v.index)}
                className={[
                  'ml-row',
                  selected.has(v.index) ? 'selected' : '',
                  isCurrent?.(row) ? 'current' : ''
                ].join(' ')}
                style={{ transform: `translateY(${v.start}px)`, gridTemplateColumns: template }}
                onMouseDown={(e) => {
                  if (e.button === 2 && selected.has(v.index)) return
                  click(e, v.index)
                }}
                onDoubleClick={() => onActivate?.(sorted, v.index)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  const set = selected.has(v.index) ? selected : new Set([v.index])
                  if (!selected.has(v.index)) changeSelection(set, v.index)
                  onContextMenu?.(e, selectedRows(set), sorted, v.index)
                }}
              >
                {columns.map((c) => (
                  <div key={c.key} className={`ml-cell ${c.align ?? ''}`}>
                    {c.render(row)}
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
