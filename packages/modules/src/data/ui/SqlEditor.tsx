import React, { useEffect, useRef } from 'react'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { MariaSQL, MySQL, PostgreSQL, SQLite, sql, type SQLNamespace } from '@codemirror/lang-sql'
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { colours, look } from '@devflow/ui/codeLook'
import type { DbEngine } from '@devflow/core/databases/client'

/** The SQL editor: this engine's keywords, the database's tables and columns as suggestions, in DevFlow's colours. */

const DIALECT = { postgres: PostgreSQL, mysql: MySQL, mariadb: MariaSQL, sqlite: SQLite } as Partial<Record<DbEngine, typeof PostgreSQL>>
export interface EditorHandle { /** What is selected, or all of it. */ part(): string }

export function SqlEditor({ value, onChange, onRun, engine, schema, hint, handle }: {
  value: string; onChange: (v: string) => void; onRun: () => void; engine: DbEngine; schema?: SQLNamespace; hint: string; handle?: React.MutableRefObject<EditorHandle | null>
}) {
  const box = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null)
  const now = useRef({ onChange, onRun })
  now.current = { onChange, onRun }
  const [language] = React.useState(() => new Compartment())
  const speak = () => sql({ dialect: DIALECT[engine] ?? PostgreSQL, schema, defaultSchema: engine === 'postgres' ? 'public' : undefined, upperCaseKeywords: true })
  useEffect(() => {
    const v = new EditorView({ parent: box.current!, state: EditorState.create({ doc: value, extensions: [
      lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), autocompletion({ icons: false }), highlightActiveLine(), EditorView.lineWrapping, look, syntaxHighlighting(colours),
      Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { now.current.onRun(); return true } }])),
      keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
      placeholder(hint), EditorView.contentAttributes.of({ 'aria-label': 'SQL' }), language.of(speak()),
      EditorView.updateListener.of(u => { if (u.docChanged) now.current.onChange(u.state.doc.toString()) }),
    ] }) })
    view.current = v
    if (handle) handle.current = { part: () => { const { from, to } = v.state.selection.main; return from === to ? v.state.doc.toString() : v.state.sliceDoc(from, to) } }
    return () => { v.destroy(); view.current = null }
    // One editor for as long as it is on the page; what changes is sent to it below.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { view.current?.dispatch({ effects: language.reconfigure(speak()) }) }, [engine, schema]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = view.current; if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } }) }, [value])
  return <div ref={box} className="db-editor" />
}
