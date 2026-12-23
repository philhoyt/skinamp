import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonStore, setStoreReporter } from './json-store'

interface Data {
  volume: number
  name?: string
}

const DEFAULTS: Data = { volume: 50 }

function tempFile(content?: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'skinamp-store-')), 'data.json')
  if (content !== undefined) writeFileSync(file, content)
  return file
}

const saved = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'))

function reports(): string[] {
  const messages: string[] = []
  setStoreReporter((m) => messages.push(m))
  return messages
}

afterEach(() => setStoreReporter(() => undefined))

describe('JsonStore', () => {
  it('uses the defaults on first run without reporting a problem', () => {
    const messages = reports()
    expect(new JsonStore(tempFile(), DEFAULTS).get()).toEqual(DEFAULTS)
    expect(messages).toEqual([])
  })

  it('saves the schema version next to the data and hides it from readers', () => {
    const file = tempFile()
    const store = new JsonStore(file, DEFAULTS, { version: 3 })
    store.set({ volume: 80 })
    store.flush()
    expect(saved(file)).toEqual({ schemaVersion: 3, volume: 80 })
    expect(new JsonStore(file, DEFAULTS, { version: 3 }).get()).toEqual({ volume: 80 })
  })

  it('reads a file saved before versions existed', () => {
    const file = tempFile(JSON.stringify({ volume: 20, name: 'old' }))
    expect(new JsonStore(file, DEFAULTS).get()).toEqual({ volume: 20, name: 'old' })
  })

  it('migrates a file saved at an older version', () => {
    const file = tempFile(JSON.stringify({ vol: 0.2 }))
    const store = new JsonStore(file, DEFAULTS, {
      version: 2,
      migrate: (data, from) => {
        expect(from).toBe(1)
        return { volume: Number(data.vol) * 100 }
      }
    })
    expect(store.get()).toEqual({ volume: 20 })
  })

  it.each(['{ "volume": 2', '[1, 2]', 'null', ''])(
    'keeps an unusable file (%j) aside and falls back to the defaults',
    (content) => {
      const messages = reports()
      const file = tempFile(content)
      const store = new JsonStore(file, DEFAULTS)
      expect(store.get()).toEqual(DEFAULTS)
      expect(readFileSync(`${file}.corrupt`, 'utf8')).toBe(content)
      expect(messages).toHaveLength(1)
      store.flush()
      expect(saved(file)).toEqual({ schemaVersion: 1, volume: 50 })
    }
  )

  it('backs up a file from a newer version before it can overwrite it', () => {
    const messages = reports()
    const content = JSON.stringify({ schemaVersion: 9, volume: 70, future: true })
    const file = tempFile(content)
    const store = new JsonStore(file, DEFAULTS, { version: 2, migrate: () => ({}) })
    expect(store.get()).toMatchObject({ volume: 70 })
    expect(readFileSync(`${file}.v9.bak`, 'utf8')).toBe(content)
    expect(existsSync(file)).toBe(true)
    expect(messages).toHaveLength(1)
  })
})
