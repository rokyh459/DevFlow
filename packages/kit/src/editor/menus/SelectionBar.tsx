import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useOnScreen } from '@devflow/ui/onScreen'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Bold, Code, Italic, Link2, Strikethrough } from 'lucide-react'
import { Pick, type PickOption } from '../Pick'

/* ═══════════════ The bar over selected text ═══════════════ */

const TEXT_KINDS: PickOption<string>[] = [
  { value: 'p', label: 'Text' }, { value: '1', label: 'Heading 1' }, { value: '2', label: 'Heading 2' }, { value: '3', label: 'Heading 3' },
]

/** Where the part of the page that scrolls begins on the screen: what stays above it isn't covered. */
export function scrollEdge(from: HTMLElement) {
  for (let el: Element | null = from; el;) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return Math.max(0, el.getBoundingClientRect().top)
    const up: Node | null = el.assignedSlot ?? el.parentNode
    el = up instanceof ShadowRoot ? up.host : up instanceof Element ? up : null
  }
  return 0
}

export function SelectionBar({ editor }: { editor: Editor }) {
  const [, redraw] = useState(0)
  const [linking, setLinking] = useState<string | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  // Its own menu has the keyboard while it is open: the bar stays for that.
  // Known before the editor hears of the blur, as that draws this again at once.
  const held = useRef(false)
  useEffect(() => {
    let dom: HTMLElement | null = null
    const blur = (e: FocusEvent) => { held.current = !!bar.current?.contains(e.relatedTarget as Node | null) }
    const focus = () => { held.current = false }
    const off = () => { dom?.removeEventListener('blur', blur, true); dom?.removeEventListener('focus', focus, true) }
    const on = () => { off(); dom = editor.view.dom; dom.addEventListener('blur', blur, true); dom.addEventListener('focus', focus, true) }
    // It may not be on the page yet: there is nothing to listen to before that.
    if (!editor.isDestroyed) on()
    editor.on('mount', on)
    return () => { off(); editor.off('mount', on) }
  }, [editor])
  useEffect(() => {
    const on = () => redraw(n => n + 1)
    const off = () => { setLinking(null); redraw(n => n + 1) }
    editor.on('selectionUpdate', on); editor.on('transaction', on); editor.on('blur', on); editor.on('focus', on)
    editor.on('selectionUpdate', () => { if (editor.state.selection.empty) off() })
    window.addEventListener('scroll', on, true)
    return () => { editor.off('selectionUpdate', on); editor.off('transaction', on); editor.off('blur', on); editor.off('focus', on); window.removeEventListener('scroll', on, true) }
  }, [editor])
  useOnScreen(bar, () => (editor.isDestroyed ? null : editor.view.dom))
  const { state, view } = editor
  const sel = state.selection
  const show = linking !== null || (!sel.empty && sel instanceof TextSelection && (editor.isFocused || held.current) && sel.$from.parent.type.name !== 'codeBlock')
  if (!show) return null
  const from = view.coordsAtPos(sel.from), to = view.coordsAtPos(sel.to)
  // Above the text, and above the top of the block it is in when that is close (a callout, a toggle and its title), so it
  // covers none of it. From where the selection starts, inside the text's column: the handle beside it stays clear.
  let over = Math.min(from.top, to.top)
  for (let d = sel.$from.depth; d > 0; d--) {
    const edge = (view.nodeDOM(sel.$from.before(d)) as HTMLElement | null)?.getBoundingClientRect?.().top
    if (edge !== undefined && from.top - edge < 80) over = Math.min(over, edge)
  }
  const page = view.dom.getBoundingClientRect(), room = scrollEdge(view.dom)
  const width = bar.current?.offsetWidth ?? 330
  const left = Math.max(Math.max(8, page.left), Math.min(Math.min(from.left, to.left), page.right - width, window.innerWidth - width - 8))
  const below = Math.max(from.bottom, to.bottom)
  // Scrolled out of sight, it has nothing to stand by.
  if (below < room || Math.min(from.top, to.top) > window.innerHeight) return null
  const top = over - 48 < room + 4 ? below + 8 : over - 48
  const block = sel.$from.parent
  const kind = block.type.name === 'heading' ? String(block.attrs.level) : 'p'
  const mark = (name: string, run: () => void, icon: ReactNode, label: string) => (
    <button type="button" className="ed-bar-btn" aria-pressed={editor.isActive(name)} aria-label={label} title={label} onClick={run}>{icon}</button>
  )
  const applyLink = () => {
    const url = (linking ?? '').trim()
    const chain = editor.chain().focus().extendMarkRange('link')
    if (!url) chain.unsetLink().run()
    else chain.setLink({ href: /^(https?:|mailto:|#)/i.test(url) ? url : `https://${url}` }).run()
    setLinking(null)
  }
  return (
    <div ref={bar} className="ed-pop ed-bar" style={{ position: 'fixed', top, left }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { held.current = false; redraw(n => n + 1) } }} onMouseDown={e => { if (!(e.target as HTMLElement).closest('input, select')) e.preventDefault() }}>
      {linking !== null ? <>
        <input autoFocus className="ed-bar-input" value={linking} placeholder="Paste a link" aria-label="Link"
          onChange={e => setLinking(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyLink() } if (e.key === 'Escape') { e.preventDefault(); setLinking(null); editor.commands.focus() } }} />
        <button type="button" className="ed-bar-btn wide" onClick={applyLink}>{linking.trim() ? 'Link' : 'Remove'}</button>
      </> : <>
        {(block.type.name === 'paragraph' || block.type.name === 'heading') && (
          <Pick className="ed-bar-kind" label="Turn into" value={kind} options={TEXT_KINDS} onChange={v => {
            if (v === 'p') editor.chain().focus().setParagraph().run()
            else editor.chain().focus().setHeading({ level: Number(v) as 1 | 2 | 3 }).run()
          }} />
        )}
        {mark('bold', () => editor.chain().focus().toggleBold().run(), <Bold size={15} />, 'Bold (⌘B)')}
        {mark('italic', () => editor.chain().focus().toggleItalic().run(), <Italic size={15} />, 'Italic (⌘I)')}
        {mark('strike', () => editor.chain().focus().toggleStrike().run(), <Strikethrough size={15} />, 'Strikethrough')}
        {mark('code', () => editor.chain().focus().toggleCode().run(), <Code size={15} />, 'Code (⌘E)')}
        {mark('link', () => setLinking(String(editor.getAttributes('link').href ?? '')), <Link2 size={15} />, 'Link (⌘K)')}
      </>}
    </div>
  )
}
