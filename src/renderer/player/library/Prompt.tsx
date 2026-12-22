import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Ask = (title: string, initial?: string) => Promise<string | null>
type Confirm = (message: string) => Promise<boolean>

const Ctx = createContext<{ ask: Ask; confirm: Confirm }>({
  ask: async () => null,
  confirm: async () => false
})

export function usePrompt(): { ask: Ask; confirm: Confirm } {
  return useContext(Ctx)
}

interface Dialog {
  title: string
  value: string | null
  resolve: (v: string | null) => void
}

/** Small Winamp-style dialogs drawn inside the Media Library (Electron has no window.prompt). */
export function PromptProvider({ children }: { children: ReactNode }): ReactNode {
  const [dialog, setDialog] = useState<Dialog | null>(null)

  const ask = useCallback<Ask>(
    (title, initial = '') =>
      new Promise((resolve) => setDialog({ title, value: initial, resolve })),
    []
  )
  const confirm = useCallback<Confirm>(
    (message) =>
      new Promise((resolve) =>
        setDialog({ title: message, value: null, resolve: (v) => resolve(v !== null) })
      ),
    []
  )

  const close = (v: string | null): void => {
    dialog?.resolve(v)
    setDialog(null)
  }

  return (
    <Ctx.Provider value={{ ask, confirm }}>
      {children}
      {dialog && (
        <div className="ml-dialog-backdrop" onMouseDown={() => close(null)}>
          <form
            className="ml-dialog"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              close(dialog.value === null ? '' : dialog.value.trim() || null)
            }}
          >
            <div className="ml-dialog-title">{dialog.title}</div>
            {dialog.value !== null && (
              <input
                autoFocus
                value={dialog.value}
                onChange={(e) => setDialog({ ...dialog, value: e.target.value })}
                onKeyDown={(e) => e.key === 'Escape' && close(null)}
              />
            )}
            <div className="ml-buttons right">
              <button type="submit" autoFocus={dialog.value === null}>
                OK
              </button>
              <button type="button" onClick={() => close(null)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </Ctx.Provider>
  )
}
