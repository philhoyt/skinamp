import { EventEmitter } from 'node:events'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { DownloadEntry } from '@shared/ipc'
import type { Song } from '@shared/subsonic-types'
import { JsonStore } from '../json-store'

interface CacheIndex {
  entries: Record<string, DownloadEntry>
}

export function safeFileName(id: string, suffix?: string): string {
  const base = id.replace(/[^a-zA-Z0-9_-]/g, '_')
  const ext = (suffix ?? 'bin').replace(/[^a-zA-Z0-9]/g, '') || 'bin'
  return `${base}.${ext}`
}

/** Picks done entries to delete, least recently used first, until under the limit. */
export function selectEvictions(
  entries: DownloadEntry[],
  limitBytes: number,
  protectedIds: Set<string> = new Set()
): string[] {
  const done = entries.filter((e) => e.status === 'done')
  let total = done.reduce((sum, e) => sum + e.bytes, 0)
  const victims: string[] = []
  for (const e of [...done].sort((a, b) => a.lastAccess - b.lastAccess)) {
    if (total <= limitBytes) break
    if (protectedIds.has(e.songId)) continue
    victims.push(e.songId)
    total -= e.bytes
  }
  return victims
}

export class DownloadManager extends EventEmitter {
  private index: JsonStore<CacheIndex>
  private active = 0
  private readonly concurrency = 2

  constructor(
    private readonly dir: string,
    private readonly urlFor: (songId: string) => string | null,
    private readonly limitBytes: () => number
  ) {
    super()
    mkdirSync(dir, { recursive: true })
    this.index = new JsonStore<CacheIndex>(join(dir, 'index.json'), { entries: {} })
    // Interrupted downloads from a previous run go back in the queue.
    for (const e of Object.values(this.index.get().entries)) {
      if (e.status === 'downloading') e.status = 'queued'
      if (e.status === 'done' && (!e.file || !existsSync(join(dir, e.file)))) {
        delete this.index.get().entries[e.songId]
      }
    }
    this.index.flush()
    setImmediate(() => this.pump())
  }

  list(): DownloadEntry[] {
    return Object.values(this.index.get().entries)
  }

  /** Path of a fully downloaded file, or null. Marks the entry as recently used. */
  lookup(songId: string): { path: string; entry: DownloadEntry } | null {
    const e = this.index.get().entries[songId]
    if (!e || e.status !== 'done' || !e.file) return null
    const path = join(this.dir, e.file)
    if (!existsSync(path)) return null
    e.lastAccess = Date.now()
    this.index.set({})
    return { path, entry: e }
  }

  enqueue(songs: Song[]): void {
    const entries = this.index.get().entries
    for (const song of songs) {
      const existing = entries[song.id]
      if (existing && existing.status !== 'error') continue
      entries[song.id] = {
        songId: song.id,
        song,
        status: 'queued',
        bytes: 0,
        totalBytes: song.size ?? 0,
        lastAccess: Date.now()
      }
    }
    this.commit()
    this.pump()
  }

  remove(songIds: string[]): void {
    const entries = this.index.get().entries
    for (const id of songIds) {
      const e = entries[id]
      if (!e) continue
      if (e.file) rmSync(join(this.dir, e.file), { force: true })
      delete entries[id]
    }
    this.commit()
  }

  clear(): void {
    this.remove(Object.keys(this.index.get().entries))
  }

  usedBytes(): number {
    return this.list()
      .filter((e) => e.status === 'done')
      .reduce((s, e) => s + e.bytes, 0)
  }

  evict(protectedIds: Set<string> = new Set()): void {
    const victims = selectEvictions(this.list(), this.limitBytes(), protectedIds)
    if (victims.length) this.remove(victims)
  }

  private commit(): void {
    this.index.set({})
    this.emit('changed', this.list())
  }

  private pump(): void {
    while (this.active < this.concurrency) {
      const next = this.list().find((e) => e.status === 'queued')
      if (!next) return
      this.active++
      next.status = 'downloading'
      this.commit()
      void this.download(next).finally(() => {
        this.active--
        this.pump()
      })
    }
  }

  private async download(entry: DownloadEntry): Promise<void> {
    const url = this.urlFor(entry.songId)
    if (!url) {
      entry.status = 'queued'
      return
    }
    const file = safeFileName(entry.songId, entry.song.suffix)
    const part = join(this.dir, `${file}.part`)
    try {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      const len = Number(res.headers.get('content-length'))
      if (len > 0) entry.totalBytes = len
      let lastEmit = 0
      const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
      body.on('data', (chunk: Buffer) => {
        entry.bytes += chunk.length
        const now = Date.now()
        if (now - lastEmit > 300) {
          lastEmit = now
          this.emit('changed', this.list())
        }
      })
      await pipeline(body, createWriteStream(part))
      renameSync(part, join(this.dir, file))
      entry.file = file
      entry.bytes = statSync(join(this.dir, file)).size
      entry.status = 'done'
      entry.lastAccess = Date.now()
      this.commit()
      this.evict(new Set([entry.songId]))
    } catch (err) {
      rmSync(part, { force: true })
      entry.status = 'error'
      entry.bytes = 0
      entry.error = err instanceof Error ? err.message : String(err)
      this.commit()
    }
  }

  flush(): void {
    this.index.flush()
  }
}
