import { liveOf } from '@devflow/core/records'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import Suggestion from '@tiptap/suggestion'
import { CheckSquare, FileText, StickyNote } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { keysIn, openPath, projectKeys } from '@devflow/core/model/links'
import { taskKey } from '@devflow/core/model/plan'
import { useOnScreen } from '@devflow/ui/onScreen'
import { floatAt, scrollEdge, store } from './menus'
import { isOn } from '@devflow/core/modules/flags'

/* ═══════════════ “[[” for a task, doc or note ═══════════════ */

interface Target { kind: 'task' | 'doc' | 'note'; id: string; title: string; hint: string; at: string }
const ICON = { task: CheckSquare, doc: FileText, note: StickyNote }

/** Everything that can be linked, newest first, kept a moment so typing doesn't read it again for every letter. */
let kept: { at: number; list: Promise<Target[]> } | null = null
function targets(): Promise<Target[]> {
  if (kept && Date.now() - kept.at < 5000) return kept.list
  const list = (async () => {
    const [projects, tasks, docs, notes] = await Promise.all([liveOf('project'), liveOf('task'), liveOf('doc'), db.notes.toArray()])
    const byId = new Map(projects.map(p => [p.id, p])), name = (id: string | null) => byId.get(id ?? '')?.name ?? (isOn('projects') ? 'Unsorted' : 'Task')
    return [
      ...tasks.map((t): Target => { const p = byId.get(t.projectId ?? ''); return { kind: 'task', id: t.id, title: t.title, hint: p && t.number ? `${taskKey(t, p)} · ${p.name}` : name(t.projectId), at: t.updatedAt } }),
      ...docs.map((d): Target => ({ kind: 'doc', id: d.id, title: d.title, hint: `Doc · ${name(d.projectId)}`, at: d.updatedAt })),
      ...notes.filter(n => isOn('notes') && !n.deletedAt && n.kind !== 'handoff').map((n): Target => ({ kind: 'note', id: n.id, title: (n.title || n.body.trim().split('\n')[0].replace(/^[#>*\-\s[\]x]+/i, '').replace(/[`*_]+/g, '') || 'Note').slice(0, 80), hint: `Note · ${name(n.projectId)}`, at: n.updatedAt })),
    ].sort((a, b) => b.at.localeCompare(a.at))
  })()
  kept = { at: Date.now(), list }
  return list
}
async function find(query: string) {
  if (/[[\]]/.test(query) || query.length > 60) return []
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = (await targets()).filter(t => { const text = `${t.title} ${t.hint}`.toLowerCase(); return words.every(w => text.includes(w)) })
  const first = words[0]
  return (first ? hits.sort((a, b) => Number(b.title.toLowerCase().startsWith(first)) - Number(a.title.toLowerCase().startsWith(first))) : hits).slice(0, 8)
}

interface LinkState { editor: Editor; items: Target[]; index: number; at: () => DOMRect | null; pick: (t: Target) => void }
export const linking = store<LinkState | null>(null)

export const LinkCommand = Extension.create({
  name: 'linkCommand',
  addProseMirrorPlugins() {
    return [Suggestion<Target>({
      editor: this.editor, char: '[[', pluginKey: new PluginKey('linkCommand'), allowSpaces: true, allowedPrefixes: null, startOfLine: false,
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== 'codeBlock' && !(state.schema.marks.code && state.doc.rangeHasMark(range.from, range.to, state.schema.marks.code)),
      items: ({ query }) => find(query),
      command: ({ editor, range, props }) => {
        editor.chain().focus().insertContentAt(range as Range, [
          { type: 'text', text: props.title, marks: [{ type: 'link', attrs: { href: openPath(props.kind, props.id) } }] }, { type: 'text', text: ' ' },
        ]).run()
      },
      render: () => {
        let away = false // put away with Escape: it stays away while this one is written on
        return {
          onStart: p => { away = false; kept = null; linking.set(p.items?.length ? { editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick: t => p.command(t) } : null) },
          onUpdate: p => { if (!away) linking.set(p.items?.length ? { editor: p.editor, items: p.items, index: 0, at: () => p.clientRect?.() ?? null, pick: t => p.command(t) } : null) },
          onKeyDown: ({ event }) => {
            const s = linking.get()
            if (!s) return false
            if (event.key === 'Escape') { away = true; linking.set(null); return true }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { linking.set({ ...s, index: (s.index + (event.key === 'ArrowDown' ? 1 : -1) + s.items.length) % s.items.length }); return true }
            if ((event.key === 'Enter' && !event.metaKey && !event.ctrlKey) || event.key === 'Tab') { s.pick(s.items[s.index]); return true }
            return false
          },
          onExit: () => linking.set(null),
        }
      },
    })]
  },
})

export function LinkMenu({ editor }: { editor: Editor }) {
  const now = linking.use(), s = now?.editor === editor ? now : null
  const list = useRef<HTMLDivElement>(null)
  const [, redraw] = useState(0)
  const open = !!s
  useEffect(() => {
    if (!open) return
    const on = () => redraw(n => n + 1)
    window.addEventListener('scroll', on, true); window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on, true); window.removeEventListener('resize', on) }
  }, [open])
  useLayoutEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [s?.index])
  useOnScreen(list, () => (editor.isDestroyed ? null : editor.view.dom))
  if (!s) return null
  const rect = s.at(), gone = !rect || rect.bottom < scrollEdge(editor.view.dom) || rect.top > window.innerHeight
  return (
    <div className="ed-pop ed-slash" style={{ ...floatAt(rect, 336), ...(gone && { visibility: 'hidden' as const }) }} role="listbox" aria-label="Link to" ref={list} onMouseDown={e => e.preventDefault()}>
      <p className="ed-pop-group">Link to</p>
      {s.items.map((t, i) => {
        const Icon = ICON[t.kind]
        return (
          <button key={t.id} type="button" role="option" aria-selected={i === s.index} className="ed-pop-item" onMouseEnter={() => linking.set({ ...s, index: i })} onClick={() => s.pick(t)}>
            <span className="ed-pop-icon"><Icon size={16} /></span>
            <span className="ed-pop-text"><strong>{t.title}</strong><span>{t.hint}</span></span>
          </button>
        )
      })}
    </div>
  )
}

/* ═══════════════ Task keys in the text ═══════════════ */

const KEYS = new PluginKey<DecorationSet>('taskKeys')
/** “REL-7” shown as a link to that task. The text itself stays as it is written. */
function marksOf(doc: Node) {
  const out: Decoration[] = [], projects = projectKeys.get()
  if (projects.size) doc.descendants((node, pos, parent) => {
    if (!node.isText || parent?.type.name === 'codeBlock' || node.marks.some(m => m.type.name === 'code' || m.type.name === 'link')) return
    for (const { key, from, to } of keysIn(node.text!, projects)) out.push(Decoration.inline(pos + from, pos + to, { nodeName: 'a', class: 'key-link', href: openPath('key', key) }))
  })
  return DecorationSet.create(doc, out)
}
export const TaskKeys = Extension.create({
  name: 'taskKeys',
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    key: KEYS,
    state: { init: (_, state) => marksOf(state.doc), apply: (tr, old) => (tr.docChanged || tr.getMeta(KEYS) ? marksOf(tr.doc) : old) },
    props: { decorations: state => KEYS.getState(state) },
    // The projects are read a moment after the first editor opens.
    view: view => ({ destroy: projectKeys.subscribe(() => view.dispatch(view.state.tr.setMeta(KEYS, true).setMeta('addToHistory', false))) }),
  })],
})
