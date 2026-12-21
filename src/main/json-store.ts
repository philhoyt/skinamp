import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Small synchronous JSON file store with atomic writes. */
export class JsonStore<T extends object> {
  private data: T
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly file: string,
    defaults: T
  ) {
    let loaded: Partial<T> = {}
    try {
      loaded = JSON.parse(readFileSync(file, 'utf8')) as Partial<T>
    } catch {
      // first run or unreadable file: fall back to defaults
    }
    this.data = { ...defaults, ...loaded }
  }

  get(): T {
    return this.data
  }

  set(patch: Partial<T>): T {
    this.data = { ...this.data, ...patch }
    this.scheduleSave()
    return this.data
  }

  replace(next: T): void {
    this.data = next
    this.scheduleSave()
  }

  private scheduleSave(): void {
    if (this.timer) return
    this.timer = setTimeout(() => this.flush(), 250)
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2))
    renameSync(tmp, this.file)
  }
}
