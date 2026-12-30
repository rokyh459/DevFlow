import React, { useEffect, useRef } from 'react'
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { StreamLanguage, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { EditorState, Prec } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers, placeholder } from '@codemirror/view'
import { colours, look } from '@devflow/ui/codeLook'

/** A body or a script, in DevFlow's colours. `{{` suggests the variables, `pm.` what a script can use. */
export type CodeKind = 'json' | 'javascript' | 'markup' | 'graphql' | 'text'
export interface Known { name: string; detail?: string }

const WORDS = /^(?:const|let|var|function|return|if|else|for|of|in|while|do|switch|case|break|continue|new|await|async|try|catch|finally|throw|typeof|instanceof|class|extends|null|undefined|true|false|this|query|mutation|subscription|fragment|on)\b/
const languageOf = (kind: CodeKind) => StreamLanguage.define<{ in: string }>({
  name: kind, startState: () => ({ in: '' }),
  token(s, st) {
    if (s.match(/^\{\{\s*\$?[\w.-]+\s*\}\}/)) return 'typeName'
    if (kind === 'text') { s.next(); s.eatWhile(/[^{]/); return null }
    if (st.in === '/*' || st.in === '<!--') { const end = st.in === '/*' ? '*/' : '-->'; if (s.skipTo(end)) { s.match(end); st.in = '' } else s.skipToEnd(); return 'comment' }
    if (st.in) { // inside a string, up to a variable in it
      while (!s.eol()) { if (s.match(/^\{\{\s*\$?[\w.-]+\s*\}\}/, false)) return 'string'; const c = s.next(); if (c === '\\') s.next(); else if (c === st.in) { st.in = ''; return 'string' } }
      if (st.in !== '`') st.in = ''
      return 'string'
    }
    if (s.eatSpace()) return null
    if (kind === 'markup') { if (s.match('<!--')) { st.in = '<!--'; return 'comment' } if (s.match(/^<\/?[\w:.-]*|^\/?>/)) return 'keyword'; if (s.match(/^[\w:-]+(?==)/)) return 'typeName'; if (s.match(/^"[^"]*"/)) return 'string'; s.next(); s.eatWhile(/[^<"\s=>/{]/); return null }
    if (kind === 'javascript' && s.match('//') || kind === 'graphql' && s.eat('#')) { s.skipToEnd(); return 'comment' }
    if (kind === 'javascript' && s.match('/*')) { st.in = '/*'; return 'comment' }
    if (kind === 'json' && s.match(/^"(?:[^"\\]|\\.)*"(?=\s*:)/)) return 'keyword'
    const q = s.peek()
    if (q === '"' || (kind === 'javascript' && (q === "'" || q === '`'))) { s.next(); st.in = q; return 'string' }
    if (s.match(/^-?\d[\d.eE+_-]*/)) return 'number'
    if (s.match(WORDS)) return /^(true|false|null|undefined)$/.test(s.current()) ? 'bool' : 'keyword'
    if (s.match(/^[\w$]+/)) return null
    s.next(); return 'punctuation'
  },
  languageData: { commentTokens: { line: kind === 'graphql' ? '#' : '//' }, closeBrackets: { brackets: ['(', '[', '{', '"', "'", '`'] } },
})
const PM: Record<string, string> = {
  'pm.test': 'name, function', 'pm.expect': 'value', 'pm.response.json()': 'the body, read as JSON', 'pm.response.text()': 'the body', 'pm.response.code': 'the status', 'pm.response.responseTime': 'milliseconds', 'pm.response.headers.get': 'name', 'pm.response.to.have.status': 'number', 'pm.response.to.have.header': 'name', 'pm.response.to.be.ok': 'the status is 200',
  'pm.environment.get': 'name', 'pm.environment.set': 'name, value', 'pm.collectionVariables.get': 'name', 'pm.collectionVariables.set': 'name, value', 'pm.globals.get': 'name', 'pm.globals.set': 'name, value', 'pm.variables.get': 'name, from anywhere', 'pm.variables.set': 'for this run only', 'pm.variables.replaceIn': 'fills in {{names}}',
  'pm.request.url': 'can be changed before it goes', 'pm.request.headers.upsert': '{ key, value }', 'pm.request.body.raw': 'can be changed before it goes', 'pm.sendRequest': 'address or request, function', 'pm.iterationData.get': 'from the data file', 'pm.cookies.get': 'name', 'pm.execution.setNextRequest': 'name, or null to stop', 'pm.execution.skipRequest()': 'don’t send it', 'pm.info.requestName': '', 'pm.info.iteration': '',
}

export default function CodeBox({ value, onChange, kind, label, hint = '', known, id }: { value: string; onChange: (v: string) => void; kind: CodeKind; label: string; hint?: string; known: Known[]; id?: string }) {
  const box = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), now = useRef({ onChange, known })
  now.current = { onChange, known }
  useEffect(() => {
    const suggest = (c: CompletionContext) => {
      const open = c.matchBefore(/\{\{\s*\$?[\w.-]*/)
      if (open) return { from: open.from, options: now.current.known.map(k => ({ label: `{{${k.name}}}`, detail: k.detail, apply: (v: EditorView, _: unknown, from: number, to: number) => { const end = v.state.sliceDoc(to, to + 2) === '}}' ? to + 2 : to, insert = `{{${k.name}}}`; v.dispatch({ changes: { from, to: end, insert }, selection: { anchor: from + insert.length } }) } })), validFor: /^\{\{\s*\$?[\w.-]*$/ }
      const word = kind === 'javascript' && c.matchBefore(/\bpm[\w.]*/)
      return word ? { from: word.from, options: Object.entries(PM).map(([label, detail]) => ({ label, detail })), validFor: /^[\w.]*$/ } : null
    }
    const v = new EditorView({ parent: box.current!, state: EditorState.create({ doc: value, extensions: [
      lineNumbers(), history(), drawSelection(), bracketMatching(), closeBrackets(), autocompletion({ icons: false, override: [suggest] }), highlightActiveLine(), EditorView.lineWrapping, indentUnit.of('  '), look, syntaxHighlighting(colours), languageOf(kind),
      // The form sends it.
      Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => true }])),
      keymap.of([...closeBracketsKeymap, ...completionKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]), placeholder(hint), EditorView.contentAttributes.of({ 'aria-label': label, ...(id ? { id } : {}) }),
      EditorView.updateListener.of(u => { if (u.docChanged) now.current.onChange(u.state.doc.toString()) }),
    ] }) })
    view.current = v
    return () => { v.destroy(); view.current = null }
    // One editor for each kind; other text is sent to it below.
  }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = view.current; if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } }) }, [value])
  return <div ref={box} className="api-editor" />
}
