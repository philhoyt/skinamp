import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Key the file's schema version is saved under, next to the data. */
const VERSION_KEY = 'schemaVersion'
/** Files written before versions existed count as this version. */
const UNVERSIONED = 1

type Fields = Record<string, unknown>

export interface JsonStoreOptions {
  /** Schema version of the data this build writes. Raise it with a `migrate`. */
  version?: number
  /** Converts the fields of a file saved at the older version `from`. */
  migrate?: (data: Fields, from: number) => Fields
}

let report: (message: string) => void = () => undefined

/** Where stores report files they could not use. Set once, before any store is made. */
export function setStoreReporter(fn: (message: string) => void): void {
  report = fn
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Small synchronous JSON file store with atomic writes and a schema version. */
export class JsonStore<T extends object> {
  private data: T
  private timer: NodeJS.Timeout | null = null
  private readonly version: number

  constructor(
    private readonly file: string,
    defaults: T,
    options: JsonStoreOptions = {}
  ) {
    this.version = options.version ?? UNVERSIONED
    this.data = { ...defaults, ...(this.load(options.migrate) as Partial<T>) }
  }

  /** The saved fields, migrated to this build's version; empty when there are none to use. */
  private load(migrate: JsonStoreOptions['migrate']): Fields {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch {
      return {} // first run
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = undefined
    }
    if (!isFields(parsed)) {
      // Keep the unreadable file for recovery; the next save would overwrite it.
      const kept = this.setAside(`${this.file}.corrupt`, renameSync)
      report(`${this.file} is not valid JSON; using defaults${kept}`)
      return {}
    }
    const { [VERSION_KEY]: saved, ...data } = parsed
    const from = typeof saved === 'number' ? saved : UNVERSIONED
    if (from > this.version) {
      // Written by a newer Skinamp: this build's save will drop what it doesn't know.
      const kept = this.setAside(`${this.file}.v${from}.bak`, copyFileSync)
      report(`${this.file} has schema ${from}, newer than ${this.version}${kept}`)
      return data
    }
    if (from < this.version && migrate) return migrate(data, from)
    return data
  }

  private setAside(to: string, move: (from: string, to: string) => void): string {
    try {
      move(this.file, to)
      return `; kept a copy at ${to}`
    } catch {
      return ''
    }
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
    writeFileSync(tmp, JSON.stringify({ [VERSION_KEY]: this.version, ...this.data }, null, 2))
    renameSync(tmp, this.file)
  }
}
