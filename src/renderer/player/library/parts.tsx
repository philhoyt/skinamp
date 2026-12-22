import { useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Song } from '@shared/subsonic-types'
import { useLibrary } from './context'
import { formatDuration } from './format'
import { FOCUS_CLASS, moveFocus, navigate, pageSize, useTypeAhead } from './keys'

export interface PaneItem {
  id: string
  label: string
  detail?: string | number
}

/** Single-select filter list (Artist / Album / Genre panes), Winamp ML style. */
export function PaneList({
  title,
  detailTitle,
  items,
  selectedId,
  onSelect,
  onActivate,
  onContextMenu,
  empty
}: {
  title: string
  detailTitle?: string
  items: PaneItem[]
  /** Shown inside the list when it has no items (e.g. Loading…, an error). */
  empty?: ReactNode
  selectedId: string | null
  onSelect: (id: string) => void
  onActivate?: (id: string) => void
  onContextMenu?: (e: React.MouseEvent, id: string) => void
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const typeAhead = useTypeAhead()
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 15,
    overscan: 20
  })
  const index = items.findIndex((i) => i.id === selectedId)
  return (
    <div className="ml-list">
      <div
        className="ml-list-head"
        style={{ gridTemplateColumns: detailTitle ? '1fr 54px' : '1fr' }}
      >
        <div className="ml-col-head">{title}</div>
        {detailTitle && <div className="ml-col-head right">{detailTitle}</div>}
      </div>
      <div
        className={`ml-list-body ${FOCUS_CLASS}`}
        ref={ref}
        tabIndex={0}
        onKeyDown={(e) => {
          const el = e.currentTarget
          const moved = navigate(e.key, index, items.length, pageSize(el, 15))
          let target: number | null = moved
          if (moved === null) {
            if (e.key === 'Enter') {
              if (selectedId) onActivate?.(selectedId)
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              moveFocus(el, e.key === 'ArrowRight' ? 1 : -1)
            } else {
              target = typeAhead(e, () => items.map((it) => it.label), index)
              if (target === null) return
            }
          }
          e.preventDefault()
          const item = target === null ? undefined : items[target]
          if (item && target !== null) {
            onSelect(item.id)
            v.scrollToIndex(target)
          }
        }}
      >
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((row) => {
            const item = items[row.index]!
            return (
              <div
                key={item.id}
                className={`ml-row ${item.id === selectedId ? 'selected' : ''}`}
                style={{
                  transform: `translateY(${row.start}px)`,
                  gridTemplateColumns: detailTitle ? '1fr 54px' : '1fr'
                }}
                onMouseDown={() => onSelect(item.id)}
                onDoubleClick={() => onActivate?.(item.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  onSelect(item.id)
                  onContextMenu?.(e, item.id)
                }}
              >
                <div className="ml-cell">{item.label}</div>
                {detailTitle && <div className="ml-cell right">{item.detail}</div>}
              </div>
            )
          })}
        </div>
        {!items.length && empty && <div className="ml-empty">{empty}</div>}
      </div>
    </div>
  )
}

/** Play / Enqueue buttons and a status line, as at the bottom of Winamp's Media Library. */
export function TrackFooter({
  songs,
  selected,
  children
}: {
  songs: Song[]
  selected: Song[]
  children?: ReactNode
}): ReactNode {
  const { player, status } = useLibrary()
  const target = selected.length ? selected : songs
  const total = songs.reduce((t, s) => t + (s.duration ?? 0), 0)
  return (
    <div className="ml-footer">
      <div className="ml-buttons">
        <button disabled={!target.length} onClick={() => player.play(target)}>
          Play
        </button>
        <button disabled={!target.length} onClick={() => player.enqueue(target)}>
          Enqueue
        </button>
        {children}
      </div>
      <div className="ml-status">
        {status ??
          `${songs.length} item${songs.length === 1 ? '' : 's'} [${formatDuration(total)}]${
            selected.length ? `, ${selected.length} selected` : ''
          }`}
      </div>
    </div>
  )
}

/** Loading or error text for inside a list, so the view's layout stays put. */
export function listStatus(
  state: { loading: boolean; error: string | null; reload: () => void },
  otherwise: ReactNode
): ReactNode {
  if (state.error) return <Loading error={state.error} retry={state.reload} />
  return state.loading ? 'Loading…' : otherwise
}

export function Loading({
  error,
  retry
}: {
  error?: string | null
  retry?: () => void
}): ReactNode {
  if (error)
    return (
      <div className="ml-empty">
        {error} {retry && <button onClick={retry}>Retry</button>}
      </div>
    )
  return <div className="ml-empty">Loading…</div>
}

/** Vertical split with a draggable divider; sizes are a fraction of the height. */
export function Split({
  top,
  bottom,
  ratio,
  onRatio
}: {
  top: ReactNode
  bottom: ReactNode
  ratio: number
  onRatio: (r: number) => void
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div className="ml-split" ref={ref}>
      <div className="ml-split-top" style={{ flexBasis: `${ratio * 100}%` }}>
        {top}
      </div>
      <div
        className="ml-split-bar"
        onMouseDown={(e) => {
          e.preventDefault()
          const box = ref.current!.getBoundingClientRect()
          const move = (ev: MouseEvent): void =>
            onRatio(Math.min(0.8, Math.max(0.15, (ev.clientY - box.top) / box.height)))
          const up = (): void => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', up)
          }
          window.addEventListener('mousemove', move)
          window.addEventListener('mouseup', up)
        }}
      />
      <div className="ml-split-bottom">{bottom}</div>
    </div>
  )
}
