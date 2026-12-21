import { safeStorage } from 'electron'
import type { ServerCredentials } from './subsonic/client'
import { JsonStore } from './json-store'

interface StoredSession {
  serverUrl?: string
  username?: string
  /** Password encrypted with the OS keychain (safeStorage), base64. */
  secret?: string
  /** Set when the OS has no keychain; password kept base64 only. */
  plain?: boolean
}

export class CredentialStore {
  private store: JsonStore<StoredSession>

  constructor(file: string) {
    this.store = new JsonStore<StoredSession>(file, {})
  }

  load(): ServerCredentials | null {
    const s = this.store.get()
    if (!s.serverUrl || !s.username || !s.secret) return null
    try {
      const buf = Buffer.from(s.secret, 'base64')
      const password = s.plain ? buf.toString('utf8') : safeStorage.decryptString(buf)
      return { serverUrl: s.serverUrl, username: s.username, password }
    } catch {
      return null
    }
  }

  save(creds: ServerCredentials): void {
    const encrypt = safeStorage.isEncryptionAvailable()
    const secret = encrypt
      ? safeStorage.encryptString(creds.password).toString('base64')
      : Buffer.from(creds.password, 'utf8').toString('base64')
    this.store.replace({
      serverUrl: creds.serverUrl,
      username: creds.username,
      secret,
      plain: !encrypt
    })
    this.store.flush()
  }

  clear(): void {
    const { serverUrl, username } = this.store.get()
    this.store.replace({ serverUrl, username })
    this.store.flush()
  }

  lastServer(): { serverUrl?: string; username?: string } {
    const { serverUrl, username } = this.store.get()
    return { serverUrl, username }
  }
}
