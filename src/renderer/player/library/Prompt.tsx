import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Ask = (title: string, initial?: string) => Promise<string | null>
type Confirm = (message: string) => Promise<boolean>
/** Shows a message with one button per choice plus Cancel. Resolves to the choice, or null. */
type Choose = <T extends string>(message: string, choices: T[]) => Promise<T | null>

interface Prompts {
  ask: Ask
  confirm: Confirm
  choose: Choose
}

const Ctx = createContext<Prompts>({
  ask: async () => null,
  confirm: async () => false,
  choose: async () => null
})

export function usePrompt(): Prompts {
  return useContext(Ctx)
}

interface Dialog {
  title: string
  value: string | null
  /** Buttons that replace OK. */
  choices?: string[]
  resolve: (v: string | null) => void
}

/**
 * Small Winamp-style dialogs (Electron has no window.prompt). They are drawn
 * over the Media Library unless `frame` puts them somewhere else.
 */
export function PromptProvider({
  children,
  frame
}: {
  children: ReactNode
  /** Draws the dialog; `cancel` answers it as cancelled. */
  frame?: (dialog: ReactNode, cancel: () => void) => ReactNode
}): ReactNode {
  const [dialog, setDialogState] = useState<Dialog | null>(null)
  // One dialog at a time: a dialog that gets replaced is answered as cancelled,
  // so whoever opened it is not left waiting.
  const setDialog = useCallback((next: Dialog | null) => {
    setDialogState((prev) => {
      if (prev && next && prev.resolve !== next.resolve) prev.resolve(null)
      return next
    })
  }, [])

  const ask = useCallback<Ask>(
    (title, initial = '') =>
      new Promise((resolve) => setDialog({ title, value: initial, resolve })),
    [setDialog]
  )
  const confirm = useCallback<Confirm>(
    (message) =>
      new Promise((resolve) =>
        setDialog({ title: message, value: null, resolve: (v) => resolve(v !== null) })
      ),
    [setDialog]
  )
  const choose = useCallback<Choose>(
    <T extends string>(message: string, choices: T[]) =>
      new Promise<T | null>((resolve) =>
        setDialog({ title: message, value: null, choices, resolve: (v) => resolve(v as T | null) })
      ),
    [setDialog]
  )

  const close = (v: string | null): void => {
    dialog?.resolve(v)
    setDialog(null)
  }

  const form = dialog && (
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
        {dialog.choices ? (
          dialog.choices.map((c, i) => (
            <button key={c} type="button" autoFocus={i === 0} onClick={() => close(c)}>
              {c}
            </button>
          ))
        ) : (
          <button type="submit" autoFocus={dialog.value === null}>
            OK
          </button>
        )}
        <button type="button" onClick={() => close(null)}>
          Cancel
        </button>
      </div>
    </form>
  )

  return (
    <Ctx.Provider value={{ ask, confirm, choose }}>
      {children}
      {form &&
        (frame ? (
          frame(form, () => close(null))
        ) : (
          <div className="ml-dialog-backdrop" onMouseDown={() => close(null)}>
            {form}
          </div>
        ))}
    </Ctx.Provider>
  )
}
