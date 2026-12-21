import { useState, type ReactNode } from 'react'
import type { SessionInfo } from '@shared/ipc'
import { errorMessage } from '../api'

export function LoginView({
  session,
  onLogin
}: {
  session: SessionInfo
  onLogin: (s: SessionInfo) => void
}): ReactNode {
  const [serverUrl, setServerUrl] = useState(session.serverUrl ?? '')
  const [username, setUsername] = useState(session.username ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="login">
      <form
        className="login-card"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            onLogin(await window.skinamp.session.login({ serverUrl, username, password }))
          } catch (err) {
            const msg = errorMessage(err)
            setError(
              /net::ERR_/.test(msg)
                ? `Could not reach the server (${msg.replace(/^.*net::/, '')}). Check the address, and whether it uses http:// or https://.`
                : msg
            )
          } finally {
            setBusy(false)
          }
        }}
      >
        <h1>⚡ Skinamp</h1>
        <p className="muted">Connect to your Navidrome server</p>
        <label>
          Server URL
          <input
            required
            autoFocus={!serverUrl}
            placeholder="https://music.example.com"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
          />
        </label>
        <label>
          Username
          <input
            required
            value={username}
            autoComplete="username"
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          Password
          <input
            required
            autoFocus={!!serverUrl}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
        <p className="muted small">Your password is stored in the system keychain.</p>
      </form>
    </div>
  )
}
