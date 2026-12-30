import React, { useEffect, useRef } from 'react'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import { StreamLanguage, bracketMatching, syntaxHighlighting } from '@codemirror/language'
import { EditorState, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers, placeholder, type DecorationSet } from '@codemirror/view'
import { tidy, writeName, type Edit } from '@devflow/core/erd/edit'
import { FLAGS, isFlag, parseErd, type ErdProblem } from '@devflow/core/erd/parse'
import { colours, look } from '@devflow/ui/codeLook'

/** The diagram's text: Eraser's syntax in DevFlow's colours, with the tables, columns and types there are as suggestions. */

interface Reading { table: boolean; props: boolean; word: number }
const language = StreamLanguage.define<Reading>({
  name: 'erd',
  startState: () => ({ table: false, props: false, word: 0 }),
  token(s, st) {
    if (s.sol()) { st.word = 0; st.props = false }
    if (s.eatSpace()) return null
    if (s.match('//')) { s.skipToEnd(); return 'comment' }
    if (st.props) { if (s.eat(']')) { st.props = false; return 'punctuation' } s.next(); s.eatWhile(/[^\]]/); return 'comment' }
    if (s.eat('{')) { st.table = true; st.word = 0; return 'punctuation' }
    if (s.eat('}')) { st.table = false; st.word = 0; return 'punctuation' }
    if (s.eat('[')) { st.props = true; return 'punctuation' }
    if (!st.table && (s.match('<>') || s.match(/^[<>]/) || s.match(/^-(?=\s)/))) return 'keyword'
    if (s.eat('.')) return 'punctuation'
    const word = s.match(/^"[^"]*"?/) || (st.table && st.word > 0 ? s.match(/^[^\s}(]+(\([^)]*\)?)?(\[\])*/) : s.match(/^[^\s{}[\]<>."]+/))
    if (!word) { s.next(); return null }
    const n = st.word++, text = s.current()
    if (!st.table) return n === 0 && /^\s*(\[|\{)/.test(s.string.slice(s.pos)) ? 'typeName' : null
    return n === 0 ? null : isFlag(text) ? 'keyword' : n === 1 ? 'typeName' : 'comment'
  },
  languageData: { commentTokens: { line: '//' } },
})

const TYPES = ['uuid', 'string', 'text', 'varchar(255)', 'int', 'bigint', 'serial', 'boolean', 'decimal(10,2)', 'float', 'date', 'time', 'timestamp', 'timestamptz', 'json', 'enum()', 'blob']
const ABOUT: Record<string, string> = { pk: 'the table’s key', fk: 'points at another table', unique: 'no two alike', null: 'may be empty' }
function suggest(c: CompletionContext) {
  const line = c.state.doc.lineAt(c.pos), before = line.text.slice(0, c.pos - line.from)
  if (before.includes('//')) return null
  const text = c.state.doc.toString(), erd = parseErd(text), word = c.matchBefore(/[\w$-]*/)!
  const give = (options: Completion[]) => ({ from: word.from, options, validFor: /^[\w$-]*$/ })
  const inside = erd.tables.some(t => t.bodyAt && c.pos >= t.bodyAt.from && c.pos <= t.bodyAt.to)
  if (inside) {
    const words = before.replace(/^.*\{/, '').trimStart().split(/\s+/)
    if (words.length < 2) return null
    const flags = FLAGS.filter(f => !words.includes(f)).map(label => ({ label, detail: ABOUT[label], type: 'keyword' }))
    return give(words.length === 2 ? [...TYPES.map(label => ({ label, type: 'type', boost: 1 })), ...flags] : flags)
  }
  const dotted = /(?:"([^"]+)"|([\w$-]+))\.[\w$-]*$/.exec(before)
  if (dotted) return give((erd.byName.get(dotted[1] ?? dotted[2])?.columns ?? []).map(x => ({ label: x.name, apply: writeName(x.name), detail: x.type })))
  if (!c.explicit && word.from === word.to && !/[<>-]\s+$/.test(before)) return null
  return give(erd.tables.map(t => ({ label: t.name, apply: writeName(t.name), type: 'type' })))
}

const setProblems = StateEffect.define<ErdProblem[]>()
const problemMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    for (const e of tr.effects) if (e.is(setProblems)) return Decoration.set(e.value.filter(p => p.to > p.from && p.to <= tr.state.doc.length).map(p => Decoration.mark({ class: `erd-${p.level}`, attributes: { title: p.message } }).range(p.from, p.to)), true)
    return marks.map(tr.changes)
  },
  provide: f => EditorView.decorations.from(f),
})

export interface CodeHandle {
  text(): string
  /** Changes made on the canvas: in the same undo history as what is typed. */
  apply(edits: Edit[]): void
  /** The text as it was changed somewhere else. Only what differs is replaced, so the cursor stays. */
  take(text: string): void
  undo(): void
  redo(): void
  /** Shows a place in the text; `focus` also goes there. */
  show(at: number, focus?: boolean): void
}

export function ErdCode({ initial, problems, onChange, onAt, onSave, handle, inDoc }: {
  initial: string; problems: ErdProblem[]; handle: React.MutableRefObject<CodeHandle | null>; /** It stands inside a doc that is written in too. */ inDoc: boolean
  onChange: (text: string, typed: boolean) => void; /** Where the writer is, or null when they left. */ onAt: (at: number | null) => void; onSave: () => void
}) {
  const box = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), now = useRef({ onChange, onAt, onSave })
  now.current = { onChange, onAt, onSave }
  useEffect(() => {
    const v = new EditorView({ parent: box.current!, state: EditorState.create({ doc: initial, extensions: [
      lineNumbers(), history(), drawSelection(), bracketMatching(), closeBrackets(), autocompletion({ icons: false, override: [suggest] }), highlightActiveLine(), EditorView.lineWrapping, look, syntaxHighlighting(colours), language, problemMarks,
      keymap.of([{ key: 'Mod-s', run: () => { now.current.onSave(); return true } }, ...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
      placeholder('users {\n  id uuid pk\n}'), EditorView.contentAttributes.of({ 'aria-label': 'Diagram as text' }),
      EditorView.updateListener.of(u => {
        if (u.docChanged) now.current.onChange(u.state.doc.toString(), u.transactions.some(t => t.isUserEvent('input') || t.isUserEvent('delete')))
        if (u.focusChanged || ((u.selectionSet || u.docChanged) && u.view.hasFocus)) now.current.onAt(u.view.hasFocus ? u.state.selection.main.head : null)
      }),
    ] }) })
    view.current = v
    handle.current = {
      text: () => v.state.doc.toString(),
      apply: edits => { const list = tidy(edits); if (list.length) v.dispatch({ changes: list, userEvent: 'canvas' }) },
      take(text) {
        const old = v.state.doc.toString()
        let a = 0, b = 0
        while (a < old.length && a < text.length && old[a] === text[a]) a++
        while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++
        if (old !== text) v.dispatch({ changes: { from: a, to: old.length - b, insert: text.slice(a, text.length - b) }, annotations: Transaction.addToHistory.of(false) })
      },
      undo: () => void undo(v), redo: () => void redo(v),
      show(at, focus) {
        const to = Math.min(at, v.state.doc.length)
        v.dispatch({ selection: { anchor: to }, effects: EditorView.scrollIntoView(to, { y: 'start', yMargin: 48 }) })
        if (focus) v.focus()
      },
    }
    return () => { v.destroy(); view.current = null; handle.current = null }
    // One editor for as long as the diagram is open; what changes is sent to it.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { view.current?.dispatch({ effects: setProblems.of(problems) }) }, [problems])
  // Inside a doc it takes writing only while the caret is in it: with two places to write in one another, the browser
  // drops what is typed on an empty line of the doc.
  useEffect(() => {
    const el = view.current?.contentDOM, around = box.current!
    if (!el || !inDoc) return
    const on = () => { el.contentEditable = 'true' }, off = () => { el.contentEditable = 'false' }
    if (!el.contains(document.activeElement)) off()
    el.tabIndex = 0
    around.addEventListener('pointerdown', on, true); around.addEventListener('focusin', on); around.addEventListener('focusout', off)
    return () => { around.removeEventListener('pointerdown', on, true); around.removeEventListener('focusin', on); around.removeEventListener('focusout', off); on() }
  }, [inDoc])
  return <div ref={box} className="erd-code" />
}
