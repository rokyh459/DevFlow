/**
 * The popup closes the moment it loses focus, and whatever was typed but not saved yet went with it: a title saved
 * on blur, a note saved a moment after typing stops, a comment not sent. Here every keystroke in a text field or a
 * rich-text editor is also kept in localStorage (written at once, so it survives the popup closing), and when the
 * popup opens again on the same page the text is put back in the same field, with the caret in it, for the field's
 * own saving to take from there.
 *
 * A draft only goes back into a field that still holds something it held while that was being typed (where the typing
 * started, or a part of it that already saved itself): text from anywhere else is newer, and the draft is dropped.
 * A draft ends when its field, on the page, shows something else than what was typed without being typed in: the note
 * was added and the box emptied, the field saved and was reset. Leaving a field doesn't end it: some save only on a
 * button (a note being written, a comment), and the popup closing takes the focus too.
 */

type Editor = { getHTML(): string; isDestroyed?: boolean; commands: { setContent(html: string, opts?: { emitUpdate?: boolean }): boolean; focus(at?: 'end'): boolean } }
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLElement
/** `seen`: a fingerprint of every text the field had while this was typed, its start included. */
interface Draft { hash: string; key: string; seen: number[]; value: string; rich: boolean; at: number }

/** A short fingerprint of a text (FNV-1a), to recognise it again without keeping it. */
const print = (text: string) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return h >>> 0 }
const SEEN_MAX = 400

const KEY = 'devflow-popup-drafts'
/** An old draft isn't put back: the page has moved on. */
const MAX_AGE = 3 * 24 * 3600_000
/** How long the reopened page may take to show the field, once the picture of it is gone. */
const LOOK_FOR_MS = 8000
/** How long the page is still for before drafts are checked against their fields. */
const CHECK_AFTER_MS = 400
const TYPED = new Set(['text', 'search', 'url', 'email', 'tel', 'number', ''])

const editorOf = (el: Element | null): Editor | null => {
  const pm = el?.closest('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null
  return pm?.editor && !pm.editor.isDestroyed ? pm.editor : null
}
/** The element a draft belongs to: a plain text field, or the editable area of a rich-text editor. */
const fieldOf = (target: EventTarget | null): Field | null => {
  const el = target as HTMLElement | null
  if (!el?.closest || el.closest('#snapshot, [data-no-draft], [data-secret], [data-private]')) return null
  if (el instanceof HTMLTextAreaElement) return el.readOnly || el.disabled ? null : el
  if (el instanceof HTMLInputElement) return TYPED.has(el.type) && !el.readOnly && !el.disabled && el.type !== 'password' ? el : null
  const pm = el.closest<HTMLElement>('.ProseMirror')
  return pm && editorOf(pm) ? pm : null
}
const isRich = (f: Field) => !(f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement)
const valueOf = (f: Field) => (isRich(f) ? editorOf(f)?.getHTML() ?? '' : (f as HTMLInputElement).value)

/** What a field is called: the window it's in and its own label, and which of the fields so called it is. */
function keyOf(f: Field): string {
  const name = (el: Element) => el.getAttribute('aria-label') || el.getAttribute('name') || el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || el.tagName
  const own = isRich(f) ? f.closest('[aria-label]') ?? f : f
  const where = f.closest('[role="dialog"]')?.getAttribute('aria-label') ?? 'page'
  const id = `${where}|${isRich(f) ? 'rich' : f.tagName}|${name(own)}`
  const same = allFields().filter(g => g === f || `${g.closest('[role="dialog"]')?.getAttribute('aria-label') ?? 'page'}|${isRich(g) ? 'rich' : g.tagName}|${name(isRich(g) ? g.closest('[aria-label]') ?? g : g)}` === id)
  return `${id}|${same.indexOf(f)}`
}
const allFields = (): Field[] => {
  const root = document.getElementById('root')
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>('input, textarea, .ProseMirror')].map(fieldOf).filter((f): f is Field => !!f)
}

const read = (): Draft[] => { try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Draft[]).filter(d => Date.now() - d.at < MAX_AGE) } catch { return [] } }
const write = (list: Draft[]) => { try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY) } catch { /* full: nothing kept */ } }

/** Put a draft's text into its field as if it had been typed there, so the field's own state and saving follow. */
function putBack(f: Field, d: Draft) {
  if (d.rich) {
    const editor = editorOf(f)
    if (!editor) return
    editor.commands.setContent(d.value, { emitUpdate: true })
    editor.commands.focus('end')
    return
  }
  const input = f as HTMLInputElement | HTMLTextAreaElement
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set
  set?.call(input, d.value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.focus({ preventScroll: false })
  input.setSelectionRange?.(d.value.length, d.value.length)
}

/**
 * A field that only shows once something is clicked (a title, a description to edit, a note to write) asks here
 * whether a draft is waiting for it on this page: it then starts open, for the draft to go back in.
 * `name` is the field's label (aria-label, name or placeholder).
 */
export function hasDraft(name: string): boolean {
  if (document.documentElement.dataset.surface !== 'popup') return false
  return read().some(d => d.hash === location.hash && d.key.split('|')[2] === name)
}

export function keepPopupDrafts() {
  // Closing: the field being typed in lets go of the focus, so what saves on leaving it (or a moment after typing)
  // saves now, while there is still time to hand the write to the background worker (hooks.ts run).
  const letGo = () => { const el = document.activeElement as HTMLElement | null; if (el && el !== document.body) el.blur() }
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') letGo() })
  addEventListener('pagehide', letGo)
  // What each field has held since typing in it started: a draft goes back only over one of those.
  const started = new WeakMap<Field, number[]>()
  const remember = (f: Field) => { if (!started.has(f)) started.set(f, [print(valueOf(f))]) }
  addEventListener('focusin', e => { const f = fieldOf(e.target); if (f) remember(f) }, true)
  // Restoring writes into fields too: those writes are the draft already, not new typing.
  let restoring = false
  const keep = (e: Event) => {
    if (restoring) return
    const f = fieldOf(e.target)
    if (!f) return
    remember(f)
    const value = valueOf(f), seen = started.get(f)!
    const now = print(value)
    if (seen.at(-1) !== now) { seen.push(now); if (seen.length > SEEN_MAX) seen.splice(1, seen.length - SEEN_MAX) } // the start stays
    const d: Draft = { hash: location.hash, key: keyOf(f), seen, value, rich: isRich(f), at: Date.now() }
    const rest = read().filter(x => !(x.hash === d.hash && x.key === d.key))
    write(now === seen[0] ? rest : [...rest, d])
  }
  addEventListener('input', keep, true)
  // A field that shows something else now than its draft, without having been typed in, has moved on: saved and
  // emptied, or reset. Not while drafts are still being put back after opening.
  let putting = true
  const check = () => {
    if (putting) return
    const list = read(), fields = allFields()
    const next = list.filter(d => {
      if (d.hash !== location.hash) return true
      const f = fields.find(g => isRich(g) === d.rich && keyOf(g) === d.key)
      if (!f || valueOf(f) === d.value) return true
      started.delete(f)
      return false
    })
    if (next.length !== list.length) write(next)
  }
  let checkTimer: ReturnType<typeof setTimeout> | undefined
  const checkLater = () => { clearTimeout(checkTimer); checkTimer = setTimeout(check, CHECK_AFTER_MS) }
  addEventListener('click', checkLater, true)
  addEventListener('keydown', e => { if (e.key === 'Enter') checkLater() }, true)
  const watch = () => { const root = document.getElementById('root'); if (root) new MutationObserver(checkLater).observe(root, { subtree: true, childList: true }) }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', watch, { once: true }); else watch()

  // Opening again: once the page shows the fields, the drafts for this page go back in.
  const look = () => {
    const due = read().filter(d => d.hash === location.hash)
    if (!due.length) { putting = false; return }
    let until = 0
    const giveUp = Date.now() + 20_000
    const tryNow = () => {
      if (document.documentElement.classList.contains('restoring') || !document.getElementById('root')?.querySelector('.page')) return false // the picture is still up
      until ||= Date.now() + LOOK_FOR_MS
      const fields = allFields()
      const left: Draft[] = []
      for (const d of due) {
        const f = fields.find(g => isRich(g) === d.rich && keyOf(g) === d.key)
        if (!f) { left.push(d); continue }
        const now = valueOf(f)
        if (now === d.value || !d.seen.includes(print(now))) continue // all saved, or changed elsewhere: the field knows best
        restoring = true
        try { putBack(f, d) } finally { restoring = false }
        started.set(f, d.seen)
      }
      due.splice(0, due.length, ...left)
      return !due.length
    }
    const tick = () => { if (tryNow() || (until && Date.now() > until) || Date.now() > giveUp) putting = false; else setTimeout(tick, 120) }
    setTimeout(tick, 120)
  }
  look()
}
