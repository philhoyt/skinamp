import { useEffect, useState, type ReactNode } from 'react'
import type { SessionInfo } from '@shared/ipc'
import { PageHeader } from '../components/common'
import { useApp } from '../state'

export function SettingsView({ session }: { session: SessionInfo }): ReactNode {
  const { settings, updateSettings } = useApp()
  const [limit, setLimit] = useState(String(Math.round(settings.cacheLimitMB / 1024)))
  useEffect(
    () => setLimit(String(Math.round(settings.cacheLimitMB / 1024))),
    [settings.cacheLimitMB]
  )

  return (
    <div className="page settings">
      <PageHeader title="Settings" />
      <section>
        <h2>Server</h2>
        <p>
          Connected to <strong>{session.serverUrl}</strong> as <strong>{session.username}</strong>
        </p>
        <button
          className="danger"
          onClick={() => {
            if (confirm('Log out? Downloaded tracks stay on this computer.'))
              void window.skinamp.session.logout()
          }}
        >
          Log Out
        </button>
      </section>
      <section>
        <h2>Playback</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.offlineMode}
            onChange={(e) => void updateSettings({ offlineMode: e.target.checked })}
          />
          Offline mode — only play downloaded tracks; scrobbles are saved and sent later
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.notifications}
            onChange={(e) => void updateSettings({ notifications: e.target.checked })}
          />
          Show a notification when the track changes
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.alwaysOnTop}
            onChange={(e) => void updateSettings({ alwaysOnTop: e.target.checked })}
          />
          Keep the player above other windows
        </label>
      </section>
      <section>
        <h2>Offline Cache</h2>
        <label>
          Maximum size (GB){' '}
          <input
            type="number"
            min={1}
            max={2048}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            onBlur={() => {
              const gb = Math.max(1, Math.min(2048, Number(limit) || 4))
              void updateSettings({ cacheLimitMB: gb * 1024 })
            }}
          />
        </label>
        <p className="muted">
          When the cache is full, the least recently played tracks are removed first.
        </p>
      </section>
      <section>
        <h2>Shortcuts</h2>
        <p className="muted">
          Media keys and the system Now Playing controls work while music plays. Player hotkeys (Z X
          C V B) work when the player is focused. ⌘/Ctrl+L opens the library, ⌘/Ctrl+Shift+P shows
          or hides the player.
        </p>
      </section>
    </div>
  )
}
