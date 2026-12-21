import { useState, type ReactNode } from 'react'
import { naviUrl } from '@shared/ipc'
import { useApp } from '../state'

export function Cover({
  id,
  size = 300,
  className = ''
}: {
  id?: string
  size?: number
  className?: string
}): ReactNode {
  const { settings } = useApp()
  // Remember which id failed and in which mode, so going back online retries.
  const attempt = `${id}|${settings.offlineMode}`
  const [failedFor, setFailedFor] = useState<string | null>(null)
  if (!id || failedFor === attempt) return <div className={`cover cover-empty ${className}`}>♪</div>
  return (
    <img
      className={`cover ${className}`}
      src={naviUrl.cover(id, size)}
      loading="lazy"
      alt=""
      onError={() => setFailedFor(attempt)}
    />
  )
}

export function Loading(): ReactNode {
  return <div className="state-msg">Loading…</div>
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }): ReactNode {
  return (
    <div className="state-msg error">
      <p>{error}</p>
      {onRetry && <button onClick={onRetry}>Retry</button>}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }): ReactNode {
  return <div className="state-msg">{children}</div>
}

export function Rating({
  value,
  onChange
}: {
  value: number
  onChange: (v: number) => void
}): ReactNode {
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <span className="rating" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={n <= shown ? 'on' : ''}
          onMouseEnter={() => setHover(n)}
          onClick={(e) => {
            e.stopPropagation()
            onChange(n === value ? 0 : n)
          }}
          title={n === value ? 'Clear rating' : `Rate ${n}`}
        >
          ★
        </span>
      ))}
    </span>
  )
}

export function Heart({ on, onToggle }: { on: boolean; onToggle: () => void }): ReactNode {
  return (
    <button
      className={`heart ${on ? 'on' : ''}`}
      title={on ? 'Remove from favorites' : 'Add to favorites'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {on ? '♥' : '♡'}
    </button>
  )
}

export function PageHeader({
  title,
  subtitle,
  cover,
  actions
}: {
  title: string
  subtitle?: ReactNode
  cover?: ReactNode
  actions?: ReactNode
}): ReactNode {
  return (
    <header className="page-header">
      {cover}
      <div className="page-header-text">
        <h1>{title}</h1>
        {subtitle && <div className="subtitle">{subtitle}</div>}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </header>
  )
}
