import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useOnScreen } from '@devflow/ui/onScreen'
import { Extension, type Editor, type Range } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { type BlockItem, match } from './blocks'
import { scrollEdge } from './SelectionBar'

/* A small store, so the menus can live outside the editor's own DOM and still follow it. */
export function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => { value = v; subs.forEach(s => s()) },
    use: () => useSyncExternalStore(s => { subs.add(s); return () => { subs.delete(s) } }, () => value),
  }
}

/* ═══════════════ “/” for a block ═══════════════ */

/** `at` says where the “/” is now: asked again whenever the page scrolls. */
interface SlashState { /** Whose: several can be open, a note in a window beside a doc. */ editor: Editor; items: BlockItem[]; index: number; at: () => DOMRect | null; pick: (item: BlockItem) => void }
export const slash = store<SlashState | null>(null)

export const SlashCommand = Extension.create<{ items: () => BlockItem[] }>({
  name: 'slashCommand',
  addOptions: () => ({ items: () => [] }),
  addProseMirrorPlugins() {
    return [Suggestion<BlockItem>({
      editor: this.editor, char: '/', allowSpaces: false, startOfLine: false,
      // Not in code, where a slash is a slash.
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== 'codeBlock',
      items: ({ query }) => this.options.items().filter(i => match(i, query)),
      command: ({ editor, range, props }) => { editor.chain().focus().deleteRange(range as Range).run(); props.run(editor) },
      render: () => {
        let pick: (item: BlockItem) => void = () => {}
        return {
          onStart: p => { pick = item => p.command(item); slash.set({ editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick }) },
          onUpdate: p => { pick = item => p.command(item); slash.set({ editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick }) },
          onKeyDown: ({ event }) => {
            const s = slash.get()
            if (!s) return false
            if (event.key === 'Escape') { slash.set(null); return true }
            if (!s.items.length) return false
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              slash.set({ ...s, index: (s.index + (event.key === 'ArrowDown' ? 1 : -1) + s.items.length) % s.items.length })
              return true
            }
            if (event.key === 'Enter' || event.key === 'Tab') { s.pick(s.items[s.index]); return true }
            return false
          },
          onExit: () => slash.set(null),
        }
      },
    })]
  },
})

/**
 * Placed under the cursor; above it when there is no room below and more above. The side is chosen for the full list
 * (`height`), so it doesn't jump while typing; above, its bottom edge is what's fixed, so a short list stays by the cursor.
 */
export function floatAt(rect: DOMRect | null, height: number) {
  if (!rect) return { display: 'none' }
  const gap = 6, edge = 8, view = document.documentElement.clientHeight
  const under = view - rect.bottom - gap - edge, over = rect.top - gap - edge
  const below = under >= height || under >= over
  return {
    position: 'fixed' as const, left: Math.max(edge, Math.min(rect.left, window.innerWidth - 312)), maxHeight: Math.min(height, Math.max(0, below ? under : over)),
    ...(below ? { top: rect.bottom + gap } : { bottom: view - rect.top + gap }),
  }
}

export function SlashMenu({ editor }: { editor: Editor }) {
  const now = slash.use(), s = now?.editor === editor ? now : null
  const list = useRef<HTMLDivElement>(null)
  const [, redraw] = useState(0)
  const open = !!s
  // It goes where the “/” goes: the page can scroll, and the window change size, while it is open.
  useEffect(() => {
    if (!open) return
    const on = () => redraw(n => n + 1)
    window.addEventListener('scroll', on, true); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on, true); window.removeEventListener('resize', on) }
  }, [open])
  useLayoutEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [s?.index])
  useOnScreen(list, () => (editor.isDestroyed ? null : editor.view.dom))
  if (!s) return null
  const rect = s.at()
  // Scrolled out of sight, the “/” takes the menu with it; back in sight, the menu is as it was.
  const gone = !rect || rect.bottom < scrollEdge(editor.view.dom) || rect.top > window.innerHeight
  const style = { ...floatAt(rect, 336), ...(gone && { visibility: 'hidden' as const }) }
  const groups = [...new Set(s.items.map(i => i.group))]
  return (
    <div className="ed-pop ed-slash" style={style} role="listbox" aria-label="Blocks" ref={list} onMouseDown={e => e.preventDefault()}>
      {!s.items.length ? <p className="ed-pop-empty">No block called that</p> : groups.map(g => (
        <div key={g} role="group" aria-label={g}>
          <p className="ed-pop-group">{g}</p>
          {s.items.filter(i => i.group === g).map(item => {
            const at = s.items.indexOf(item)
            return (
              <button key={item.id} type="button" role="option" aria-selected={at === s.index} className="ed-pop-item"
                onMouseEnter={() => slash.set({ ...s, index: at })} onClick={() => s.pick(item)}>
                <span className="ed-pop-icon">{item.icon}</span>
                <span className="ed-pop-text"><strong>{item.label}</strong><span>{item.hint}</span></span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
