import { JsonStore } from '../json-store'

interface PendingScrobble {
  id: string
  time: number
}

/** Holds submitted scrobbles that failed (offline) and retries them later. */
export class ScrobbleQueue {
  private store: JsonStore<{ pending: PendingScrobble[] }>
  private flushing = false

  constructor(file: string) {
    this.store = new JsonStore(file, { pending: [] as PendingScrobble[] })
  }

  add(id: string, time: number): void {
    this.store.set({ pending: [...this.store.get().pending, { id, time }] })
  }

  get size(): number {
    return this.store.get().pending.length
  }

  async flush(send: (id: string, time: number) => Promise<void>): Promise<void> {
    if (this.flushing) return
    this.flushing = true
    try {
      const pending = [...this.store.get().pending]
      const failed: PendingScrobble[] = []
      for (const p of pending) {
        try {
          await send(p.id, p.time)
        } catch {
          failed.push(p)
        }
      }
      // Keep anything added while we were flushing.
      const added = this.store.get().pending.slice(pending.length)
      this.store.set({ pending: [...failed, ...added] })
    } finally {
      this.flushing = false
    }
  }
}
