import { useUi } from '../data/state'

/** What a setting's Reset does: puts it back to how it came, and offers the way back. `put` answers null when it couldn't. */
export const resetSetting = (name: string, put: () => unknown, undo: () => unknown) => async () => {
  if (await put() === null) return
  useUi.getState().toast({ text: `${name} is back to its default.`, action: { label: 'Undo', run: () => void undo() } })
}
