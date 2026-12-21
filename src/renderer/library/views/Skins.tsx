import { useEffect, useState, type ReactNode } from 'react'
import type { SkinInfo } from '@shared/ipc'
import { PageHeader } from '../components/common'
import { useApp } from '../state'

export function SkinsView(): ReactNode {
  const { settings, toast } = useApp()
  const [skins, setSkins] = useState<SkinInfo[]>([])
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    void window.skinamp.skins.list().then(setSkins)
    return window.skinamp.skins.onChange(setSkins)
  }, [])

  const imported = (ids: string[]): void => {
    if (ids.length) toast(`Imported ${ids.length} skin${ids.length === 1 ? '' : 's'}`)
    else toast('No .wsz files found')
  }

  return (
    <div
      className={`page ${dragging ? 'drop-active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setDragging(false)
        imported(await window.skinamp.skins.importFiles(Array.from(e.dataTransfer.files)))
      }}
    >
      <PageHeader
        title="Skins"
        subtitle={
          <>
            Classic Winamp skins (.wsz). Drop files here, or find thousands at the{' '}
            <a href="https://skins.webamp.org/" target="_blank" rel="noreferrer">
              Winamp Skin Museum
            </a>
            .
          </>
        }
        actions={
          <button
            className="primary"
            onClick={async () => imported(await window.skinamp.skins.importDialog())}
          >
            Import Skins…
          </button>
        }
      />
      <ul className="skin-list">
        {skins.map((s) => {
          const active = s.id === settings.currentSkin
          return (
            <li key={s.id} className={active ? 'active' : ''}>
              <span className="skin-name">
                {active && '✓ '}
                {s.name}
              </span>
              <span className="row">
                <button disabled={active} onClick={() => void window.skinamp.skins.apply(s.id)}>
                  {active ? 'In Use' : 'Apply'}
                </button>
                {s.id !== 'default' && (
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm(`Delete skin “${s.name}”?`))
                        void window.skinamp.skins.remove(s.id)
                    }}
                  >
                    Delete
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="muted hint">
        Tip: you can also drop a .wsz file straight onto the player, or pick skins from the player’s
        Options › Skins menu (right-click the player).
      </p>
    </div>
  )
}
