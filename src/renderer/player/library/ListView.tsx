import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useFrameZoom } from './GenFrame'
import { FOCUS_CLASS, moveFocus, navigate, pageSize, useTypeAhead } from './keys'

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
  /** Shift+Enter: receives the selected rows (Winamp's "enqueue"). */
  onEnqueue?: (selected: T[]) => void
  onSelectionChange?: (selected: T[]) => void
  onContextMenu?: (e: React.MouseEvent, selected: T[], rows: T[], index: number) => void
  isCurrent?: (row: T) => boolean
  empty?: ReactNode
  /** Single selection only (filter panes in the Library view). */
  single?: boolean
  /** Remembers resized column widths under this name. */
  storageKey?: string
}

const ROW = 15
const HEAD = 15
const MIN_COL = 24
/** Width a flexible (fr) column needs before the list scrolls sideways. */
const MIN_FLEX = 40

function loadWidths(key?: string): Record<string, number> {
  if (!key) return {}
  try {
    return JSON.parse(localStorage.getItem(`ml-columns:${key}`) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

function saveWidths(key: string | undefined, widths: Record<string, number>): void {
  if (key) localStorage.setItem(`ml-columns:${key}`, JSON.stringify(widths))
}

/** Winamp Media Library list: column headers, sorting, multi-select, virtualized rows. */
export function ListView<T>({
  rows,
  columns,
  rowKey,
  onActivate,
  onEnqueue,
  onSelectionChange,
  onContextMenu,
  isCurrent,
  empty,
  single,
  storageKey
}: Props<T>): ReactNode {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)
  /** The row the keyboard is on; Shift+arrows select from `anchor` to here. */
  const [cursor, setCursor] = useState(-1)
  const typeAhead = useTypeAhead()
  const zoom = useFrameZoom()
  const [widths, setWidths] = useState<Record<string, number>>(() => loadWidths(storageKey))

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
    setCursor(-1)
  }, [rows])

  const selectedRows = (set: Set<number>): T[] =>
    [...set]
      .sort((a, b) => a - b)
      .map((i) => sorted[i]!)
      .filter(Boolean)

  const changeSelection = (set: Set<number>, a: number | null, c = a ?? -1): void => {
    setSelected(set)
    setAnchor(a)
    setCursor(c)
    onSelectionChange?.(selectedRows(set))
  }

  const virtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    // The sticky header sits above the rows inside the scroll container.
    scrollMargin: HEAD,
    scrollPaddingStart: HEAD,
    overscan: 20
  })

  const click = (e: React.MouseEvent, i: number): void => {
    if (single) return changeSelection(new Set([i]), i)
    if (e.shiftKey && anchor !== null) {
      const set = new Set<number>()
      for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) set.add(k)
      return changeSelection(set, anchor, i)
    }
    if (e.metaKey || e.ctrlKey) {
      const set = new Set(selected)
      if (set.has(i)) set.delete(i)
      else set.add(i)
      return changeSelection(set, i)
    }
    changeSelection(new Set([i]), i)
  }

  /** Text used by type-ahead: the sorted column, else the first sortable one. */
  const typeAheadColumn =
    columns.find((c) => c.key === sort?.key) ?? columns.find((c) => c.sortValue)

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const el = e.currentTarget as HTMLElement
    const moved = navigate(e.key, cursor, sorted.length, pageSize(el, ROW))
    if (moved !== null) {
      if (e.shiftKey && !single && anchor !== null) {
        const set = new Set<number>()
        for (let k = Math.min(anchor, moved); k <= Math.max(anchor, moved); k++) set.add(k)
        changeSelection(set, anchor, moved)
      } else {
        changeSelection(new Set([moved]), moved)
      }
      virtualizer.scrollToIndex(moved)
    } else if (e.key === 'Enter' && e.shiftKey && onEnqueue && selected.size) {
      onEnqueue(selectedRows(selected))
    } else if (e.key === 'Enter' && cursor >= 0) {
      onActivate?.(sorted, cursor)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      moveFocus(el, e.key === 'ArrowRight' ? 1 : -1)
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'a' && !single) {
      changeSelection(new Set(sorted.map((_, k) => k)), 0, cursor)
    } else {
      const get = typeAheadColumn?.sortValue
      const hit = get ? typeAhead(e, () => sorted.map((r) => String(get(r))), cursor) : null
      if (hit === null) return
      changeSelection(new Set([hit]), hit)
      virtualizer.scrollToIndex(hit)
    }
    e.preventDefault()
  }

  const template = columns.map((c) => (widths[c.key] ? `${widths[c.key]}px` : c.width)).join(' ')
  const minWidth = columns.reduce((sum, c) => {
    const px = widths[c.key] ?? (c.width.endsWith('px') ? parseFloat(c.width) : MIN_FLEX)
    return sum + px
  }, 0)

  /** Drag a header's right edge to resize; double-click it to restore the default. */
  const startResize = (e: React.MouseEvent, key: string): void => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    // getBoundingClientRect and clientX are page px; column widths are in the list's own px.
    const startW =
      (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().width / zoom
    let latest = widths
    const move = (ev: MouseEvent): void => {
      latest = {
        ...latest,
        [key]: Math.max(MIN_COL, Math.round(startW + (ev.clientX - startX) / zoom))
      }
      setWidths(latest)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      saveWidths(storageKey, latest)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const resetWidth = (key: string): void => {
    const next = { ...widths }
    delete next[key]
    setWidths(next)
    saveWidths(storageKey, next)
  }

  return (
    <div className="ml-list">
      <div
        className={`ml-list-body ${FOCUS_CLASS}`}
        ref={scrollRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        <div style={{ minWidth }}>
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
                <div
                  className="ml-col-resize"
                  title="Drag to resize, double-click to reset"
                  onMouseDown={(e) => startResize(e, c.key)}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    resetWidth(c.key)
                  }}
                />
              </div>
            ))}
          </div>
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
                  style={{
                    transform: `translateY(${v.start - HEAD}px)`,
                    gridTemplateColumns: template
                  }}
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
    </div>
  )
}
