import { useEffect, useState, type ReactNode } from 'react'
import { UI_SCALES, type SkinInfo } from '@shared/ipc'
import { errorMessage } from '../api'
import { useLibrary } from '../context'
import { ListView } from '../ListView'
import { usePrompt } from '../Prompt'

export function LoginForm(): ReactNode {
  const { session, setSession } = useLibrary()
  const [serverUrl, setServerUrl] = useState(session?.serverUrl ?? '')
  const [username, setUsername] = useState(session?.username ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <form
      className="ml-form"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          setSession(await window.skinamp.session.login({ serverUrl, username, password }))
        } catch (err) {
          const msg = errorMessage(err)
          setError(
            /net::ERR_/.test(msg)
              ? `Could not reach the server (${msg.replace(/^.*net::/, '')}). Check the address and http:// vs https://.`
              : msg
          )
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="ml-form-title">Connect to Navidrome</div>
      <label>
        Server URL
        <input
          required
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
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && <div className="ml-error">{error}</div>}
      <div className="ml-buttons">
        <button type="submit" disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </div>
      <div className="ml-hint">The password is stored in the system keychain.</div>
    </form>
  )
}

export function PrefsView(): ReactNode {
  const { session, settings, updateSettings } = useLibrary()
  const { confirm } = usePrompt()
  const [limit, setLimit] = useState(String(Math.round(settings.cacheLimitMB / 1024)))
  useEffect(
    () => setLimit(String(Math.round(settings.cacheLimitMB / 1024))),
    [settings.cacheLimitMB]
  )

  return (
    <div className="ml-form scroll">
      <div className="ml-form-title">Server</div>
      {session?.loggedIn ? (
        <div className="ml-row-inline">
          {session.username} @ {session.serverUrl}
          <button
            onClick={async () => {
              if (await confirm('Log out? Downloaded tracks stay on this computer.'))
                void window.skinamp.session.logout()
            }}
          >
            Log out
          </button>
        </div>
      ) : (
        <LoginForm />
      )}
      <div className="ml-form-title">Playback</div>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.offlineMode}
          onChange={(e) => void updateSettings({ offlineMode: e.target.checked })}
        />
        Offline mode (play downloaded tracks only; scrobbles are sent later)
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.notifications}
          onChange={(e) => void updateSettings({ notifications: e.target.checked })}
        />
        Notify on track change
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.alwaysOnTop}
          onChange={(e) => void updateSettings({ alwaysOnTop: e.target.checked })}
        />
        Always on top
      </label>
      <div className="ml-form-title">Display</div>
      <label className="inline">
        Size
        <select
          value={settings.uiScale}
          onChange={(e) => void updateSettings({ uiScale: Number(e.target.value) })}
        >
          {UI_SCALES.map((z) => (
            <option key={z} value={z}>
              {z}×
            </option>
          ))}
        </select>
      </label>
      <div className="ml-hint">Also in the View menu: Cmd/Ctrl + and Cmd/Ctrl −.</div>
      <div className="ml-form-title">Offline cache</div>
      <label className="inline">
        Maximum size (GB)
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
      <div className="ml-hint">
        Least recently played tracks are removed first when the cache is full.
      </div>
    </div>
  )
}

export function SkinsView(): ReactNode {
  const { settings, flash } = useLibrary()
  const { confirm } = usePrompt()
  const [skins, setSkins] = useState<SkinInfo[]>([])
  const [selected, setSelected] = useState<SkinInfo | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    void window.skinamp.skins.list().then(setSkins)
    return window.skinamp.skins.onChange(setSkins)
  }, [])

  const imported = (ids: string[]): void =>
    flash(
      ids.length
        ? `Imported ${ids.length} skin${ids.length === 1 ? '' : 's'}`
        : 'No .wsz files found'
    )

  return (
    <>
      <div
        className={`ml-fill ${dragging ? 'ml-drop' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={async (e) => {
          e.preventDefault()
          e.stopPropagation()
          setDragging(false)
          imported(await window.skinamp.skins.importFiles(Array.from(e.dataTransfer.files)))
        }}
      >
        <ListView
          storageKey="skins"
          rows={skins}
          single
          rowKey={(s) => s.id}
          columns={[
            {
              key: 'name',
              label: 'Skin',
              width: '1fr',
              render: (s) => s.name,
              sortValue: (s) => s.name
            },
            {
              key: 'use',
              label: 'In use',
              width: '50px',
              align: 'center',
              render: (s) => (s.id === settings.currentSkin ? '✓' : '')
            }
          ]}
          isCurrent={(s) => s.id === settings.currentSkin}
          onSelectionChange={(sel) => setSelected(sel[0] ?? null)}
          onActivate={(rows, i) => void window.skinamp.skins.apply(rows[i]!.id)}
          empty="Drop .wsz skins here"
        />
      </div>
      <div className="ml-footer">
        <div className="ml-buttons">
          <button
            disabled={!selected}
            onClick={() => selected && void window.skinamp.skins.apply(selected.id)}
          >
            Apply
          </button>
          <button onClick={async () => imported(await window.skinamp.skins.importDialog())}>
            Import…
          </button>
          <button
            disabled={!selected || selected.id === 'default'}
            onClick={async () => {
              if (selected && (await confirm(`Delete skin “${selected.name}”?`)))
                void window.skinamp.skins.remove(selected.id)
            }}
          >
            Delete
          </button>
          <button onClick={() => window.open('https://skins.webamp.org/')}>Get skins…</button>
        </div>
        <div className="ml-status">Drop .wsz files here or on the player</div>
      </div>
    </>
  )
}
