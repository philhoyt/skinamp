import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { naviUrl, type SkinInfo } from '@shared/ipc'

export const DEFAULT_SKIN: SkinInfo = { id: 'default', name: 'Base Skin (Winamp 2.9)', url: '' }

export function skinName(file: string): string {
  return basename(file, extname(file)).replace(/[_]+/g, ' ').trim()
}

export class SkinLibrary {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  list(): SkinInfo[] {
    const files = readdirSync(this.dir)
      .filter((f) => /\.(wsz|zip)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
    return [DEFAULT_SKIN, ...files.map((f) => ({ id: f, name: skinName(f), url: naviUrl.skin(f) }))]
  }

  get(id: string): SkinInfo {
    return this.list().find((s) => s.id === id) ?? DEFAULT_SKIN
  }

  /** Copies skin files into the library. Returns the ids that were imported. */
  import(paths: string[]): string[] {
    const imported: string[] = []
    for (const p of paths) {
      if (!/\.(wsz|zip)$/i.test(p) || !existsSync(p)) continue
      let name = basename(p)
      let n = 1
      while (existsSync(join(this.dir, name))) {
        name = `${basename(p, extname(p))} (${++n})${extname(p)}`
      }
      copyFileSync(p, join(this.dir, name))
      imported.push(name)
    }
    return imported
  }

  delete(id: string): void {
    if (id === DEFAULT_SKIN.id) return
    rmSync(join(this.dir, basename(id)), { force: true })
  }
}
