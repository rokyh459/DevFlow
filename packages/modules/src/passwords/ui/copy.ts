import { useUi } from '@devflow/kit/data/state'

/*
 * What is copied from here is taken out of the clipboard again. By then the person is in another tab, where only the old
 * way of copying still works, and only with the extension's clipboardWrite permission. A website has to wait until it is
 * looked at again. What the clipboard has now can't be read without asking for a permission, so it is emptied as it is.
 */
export const CLEAR_MS = 30_000
let timer: ReturnType<typeof setTimeout> | undefined

function empty(): boolean {
  const put = (e: ClipboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData?.setData('text/plain', ' ') }
  document.addEventListener('copy', put, { capture: true, once: true })
  try { return document.execCommand('copy') } finally { document.removeEventListener('copy', put, { capture: true }) }
}
async function clear() {
  timer = undefined
  if (document.hasFocus() && await navigator.clipboard.writeText('').then(() => true, () => false)) return
  if (!empty()) addEventListener('focus', () => { if (!timer) void clear() }, { once: true })
}

export async function copySecret(label: string, value: string) {
  try { await navigator.clipboard.writeText(value) } catch { useUi.getState().toast({ text: 'It couldn’t be copied. Click in the page and try again.', tone: 'error' }); return false }
  clearTimeout(timer)
  timer = setTimeout(() => void clear(), CLEAR_MS)
  useUi.getState().toast({ text: `${label} copied, for ${CLEAR_MS / 1000} seconds` })
  return true
}
