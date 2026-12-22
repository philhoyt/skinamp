/**
 * Sends renderer-side failures to the diagnostics log: script errors and the
 * audio errors Webamp reports with console.error (MEDIA_ERR_NETWORK etc.)
 * before it silently skips to the next track.
 */

const MAX_PER_MINUTE = 60
let sent = 0
setInterval(() => (sent = 0), 60_000)

function send(area: string, message: string): void {
  if (sent++ >= MAX_PER_MINUTE) return
  void window.skinamp.log(area, message).catch(() => undefined)
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`
  if (value instanceof Event) {
    const target = value.target as HTMLMediaElement | null
    const code = target?.error?.code
    return `${value.type} event${code ? ` (media error ${code}: ${target?.error?.message ?? ''})` : ''}`
  }
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value))
}

export function installDiagnostics(): void {
  const original = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    original(...args)
    send('renderer', args.map(describe).join(' ').slice(0, 1000))
  }
  window.addEventListener('error', (e) =>
    send('renderer', `uncaught ${describe(e.error ?? e.message)}`)
  )
  window.addEventListener('unhandledrejection', (e) =>
    send('renderer', `unhandled rejection ${describe(e.reason)}`)
  )
}
