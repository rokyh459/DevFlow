import { HighlightStyle } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/** How code that is written looks in CodeMirror, in the theme's colours: the SQL editor and the diagram's text. */
export const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--accent-text)', fontWeight: '500' }, { tag: [t.string, t.special(t.string)], color: 'var(--green)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--amber)' }, { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [t.typeName, t.standard(t.name)], color: 'var(--violet)' }, { tag: [t.operator, t.punctuation], color: 'var(--text-muted)' },
])
export const look = EditorView.theme({
  // Not `font: var()` and a size: read back for the picture a reload shows (snapshot.ts), Chrome leaves that out.
  '&': { fontFamily: 'var(--ff-mono)', fontWeight: '400', lineHeight: '1.5', fontSize: '0.8125rem', color: 'var(--text)', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' }, '.cm-scroller': { font: 'inherit', lineHeight: '1.65', overflow: 'auto' }, '.cm-content': { padding: 'var(--s-3) 0', caretColor: 'var(--text)' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--text-faint)', border: '0' }, '.cm-lineNumbers .cm-gutterElement': { padding: '0 var(--s-2) 0 var(--s-3)', minWidth: '2.25rem' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in oklch, var(--text) 4%, transparent)' }, '.cm-cursor': { borderLeftColor: 'var(--text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { background: 'var(--bg-selected)' }, '.cm-placeholder': { color: 'var(--text-faint)' },
  '.cm-tooltip': { border: '1px solid var(--border)', borderRadius: 'var(--r-control)', backgroundColor: 'var(--bg-float)', color: 'var(--text)', boxShadow: 'var(--shadow-float)', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul': { font: 'var(--t-mono)', maxHeight: '16rem', padding: '4px' }, '.cm-tooltip-autocomplete > ul > li': { padding: '4px 8px', borderRadius: '6px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--bg-selected)', color: 'var(--text)' }, '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent-text)', fontWeight: '600' },
  '.cm-completionDetail': { color: 'var(--text-faint)', fontStyle: 'normal' }, '.cm-matchingBracket': { backgroundColor: 'var(--accent-soft)', outline: 'none' },
})

