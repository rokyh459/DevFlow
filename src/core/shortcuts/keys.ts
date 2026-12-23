/*
 * How keys are written down. A stroke is its modifiers and one key: `N`, `?`, `Alt+N`, `Mod+Shift+K`. Mod is ⌘ on a
 * Mac and Ctrl elsewhere, so the same shortcut works on both. One or two strokes, with a space between, are a
 * shortcut: `C T` is C, then T.
 */

export const MAX_STROKES = 2
type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & { getModifierState?(key: string): boolean }

/** Keys by where they are, for when what they type isn't a plain character: another alphabet, or Alt on a Mac. */
const BY_CODE: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/',
}
const fromCode = (code: string) => /^Key([A-Z])$/.exec(code)?.[1] ?? /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1] ?? BY_CODE[code] ?? null

/** What was pressed, or null for a modifier on its own and for what isn't a shortcut's to take. */
export function strokeOf(e: Pressed, mac: boolean): string | null {
  const { key, code } = e
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'Fn', 'OS', 'Process', 'Unidentified', 'PrintScreen'].includes(key)) return null
  // AltGr types characters, and Windows says Ctrl and Alt are down for it.
  const typed = !!e.getModifierState?.('AltGraph')
  const alt = e.altKey && !typed, ctrl = e.ctrlKey && !typed
  // The Windows key belongs to the system, but Ctrl on a Mac doesn't.
  if (!mac && e.metaKey) return null
  const mods = [(mac ? e.metaKey : ctrl) && 'Mod', mac && ctrl && 'Ctrl', alt && 'Alt'].filter(Boolean) as string[]
  let base: string | null
  let shift = e.shiftKey
  if (key === ' ') base = 'Space'
  else if (key.length > 1 && key !== 'Dead') base = key
  else if (key === 'Dead' || alt || !/^[\x21-\x7e]$/.test(key)) base = fromCode(code) ?? (key.length === 1 && key !== ' ' && !alt ? key.toUpperCase() : null)
  else {
    base = key.toUpperCase()
    // What Shift types is a key of its own: “?”, not Shift and “/”.
    if (!/[A-Z]/.test(base)) shift = false
  }
  if (!base) return null
  return [...mods, ...(shift ? ['Shift'] : []), base].join('+')
}

/** The modifiers and the key; the key itself can be a plus. */
export function partsOf(stroke: string): { mods: string[]; key: string } {
  const key = stroke.endsWith('+') ? '+' : stroke.slice(stroke.lastIndexOf('+') + 1)
  return { mods: stroke.slice(0, stroke.length - key.length).split('+').filter(Boolean), key }
}
export const strokesOf = (keys: string) => keys.split(' ').filter(Boolean)

const ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift']
/** Whether it is written the way strokeOf writes it: what a settings file may hold. */
export function isKeys(keys: string): boolean {
  const strokes = keys.split(' ')
  return strokes.length <= MAX_STROKES && strokes.every(s => {
    const { mods, key } = partsOf(s)
    return !!key && [...mods, key].join('+') === s && (/^[^\s]$/u.test(key) ? key === key.toUpperCase() : /^[A-Z][A-Za-z0-9]+$/.test(key)) && mods.every((m, i) => ORDER.includes(m) && (!i || ORDER.indexOf(mods[i - 1]) < ORDER.indexOf(m)))
  })
}

/** Works while text is being typed: it types nothing itself. */
export const worksInText = (stroke: string) => { const { mods, key } = partsOf(stroke); return mods.some(m => m !== 'Shift') || /^F\d+$/.test(key) }

const MAC: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' }
const NAMES: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', PageUp: 'Page Up', PageDown: 'Page Down' }
/** The caps to draw for a stroke. */
export const capsOf = (stroke: string, mac: boolean) => {
  const { mods, key } = partsOf(stroke)
  return [...mods.map(m => (mac ? MAC[m] : m === 'Mod' ? 'Ctrl' : m)), NAMES[key] ?? key]
}
/** In words: “Ctrl+K”, “C then T”. */
export const sayKeys = (keys: string, mac: boolean) => strokesOf(keys).map(s => capsOf(s, mac).join(mac ? '' : '+')).join(' then ')

/* ── What can't be a shortcut, and what is better not one ── */

const FIXED = /^(Escape|Tab|Enter|Space|Backspace|Delete|Home|End|Insert|PageUp|PageDown|Arrow\w+|ContextMenu)$/
const BROWSER = new Set(['Mod+T', 'Mod+N', 'Mod+W', 'Mod+Shift+T', 'Mod+Shift+N', 'Mod+Shift+W', 'Mod+Shift+Q', 'Mod+Q'])
const TEXT = new Set(['Mod+C', 'Mod+V', 'Mod+X', 'Mod+A'])
const EDITOR = new Set(['Mod+B', 'Mod+I', 'Mod+U', 'Mod+E', 'Mod+S', 'Mod+Y', 'Mod+Shift+Z', 'Mod+Shift+S', 'Mod+Shift+B', 'Mod+Shift+V'])
const PAGE = new Set(['Mod+R', 'Mod+Shift+R', 'Mod+L', 'Mod+F', 'Mod+P', 'Mod+D', 'Mod+H', 'Mod+J', 'Mod+O', 'Mod+G', 'Mod+Shift+I', 'Mod+Shift+J', 'Mod+Shift+C', 'Mod+Shift+Delete', 'Mod+-', 'Mod+=', 'Mod++', 'Mod+0', 'Alt+D', 'Alt+E', 'Alt+F', 'F1', 'F3', 'F5', 'F6', 'F11', 'F12'])

/** Why these keys can't be a shortcut, or null. */
export function refusal(keys: string): string | null {
  for (const s of strokesOf(keys)) {
    if (FIXED.test(partsOf(s).key)) return 'This key moves around, confirms or closes things, so it can’t be a shortcut.'
    if (BROWSER.has(s) || /^Mod\+(Shift\+)?Tab$/.test(s)) return 'The browser keeps these keys for its tabs and windows. DevFlow never gets them.'
    if (TEXT.has(s)) return 'These keys copy, paste and select text everywhere.'
  }
  return null
}
/** Something to know about keys that can be used, or null. */
export function caution(keys: string): string | null {
  const [first] = strokesOf(keys)
  if (!first) return null
  if (EDITOR.has(first)) return 'The text editor uses these keys too, and has them while you write.'
  if (PAGE.has(first)) return 'The browser uses these keys too. In DevFlow they will do this instead.'
  return null
}

/** The same keys, or one the start of the other: after its first stroke nobody could tell which is meant. */
export const clash = (a: string, b: string) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `)
