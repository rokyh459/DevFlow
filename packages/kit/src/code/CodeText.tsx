import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { highlightCode } from '@devflow/core/docs/highlight'
import { IconButton, SearchField } from '@devflow/ui'
import './text.css'

/* Text that is only read (an answer, a request as code): coloured, and searched. */

/** Colouring more than this makes the page stop. */
const MAX_COLOUR = 200_000

/** How a body of this type is coloured. */
export const languageFor = (type: string, text: string) => (/json/.test(type) || /^\s*[[{]/.test(text) ? 'json' : /html|xml|svg/.test(type) ? 'xml' : /css/.test(type) ? 'css' : /javascript/.test(type) ? 'javascript' : null)
/** The text as coloured HTML. null until it is ready, or when it stays plain. */
export function useColours(text: string, language: string | null) {
  const [html, setHtml] = useState<{ of: string; html: string | null } | null>(null)
  useEffect(() => {
    let live = true
    if (text.length < MAX_COLOUR) highlightCode(text, language).then(h => { if (live) setHtml({ of: text, html: h }) }, () => {})
    return () => { live = false }
  }, [text, language])
  // Colours of the text before it would show that text.
  return html?.of === text ? html.html : null
}
export function CodeText({ text, language, label }: { text: string; language: string | null; label: string }) {
  const html = useColours(text, language)
  return <pre className="code-text mono" tabIndex={0} aria-label={label}>{html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}</pre>
}

/** Where the words are in the text on the page, marked without changing it. */
export function useMarks(box: React.RefObject<HTMLElement | null>, words: string, again: unknown) {
  const [state, setState] = useState({ n: 0, at: 0 }), ranges = useRef<Range[]>([])
  useEffect(() => {
    const css = CSS as typeof CSS & { highlights?: Map<string, unknown> }, el = box.current, find = words.toLowerCase()
    ranges.current = []
    if (el && find) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes: [Text, number][] = []
      let all = ''
      while (walk.nextNode()) { const n = walk.currentNode as Text; nodes.push([n, all.length]); all += n.data }
      const low = all.toLowerCase(), place = (at: number, i: number): [Text, number, number] => { while (i + 1 < nodes.length && nodes[i + 1][1] <= at) i++; return [nodes[i][0], at - nodes[i][1], i] }
      for (let at = low.indexOf(find), i = 0; at >= 0 && ranges.current.length < 2000; at = low.indexOf(find, at + find.length)) { const r = new Range(), [a, x, j] = place(at, i), [b, y] = place(at + find.length - 1, j); r.setStart(a, x); r.setEnd(b, y + 1); i = j; ranges.current.push(r) }
    }
    setState({ n: ranges.current.length, at: 0 })
    // Another text on the page may be searched too: with nothing to find here, its marks stay.
    if (!find) return
    if (css.highlights && typeof Highlight !== 'undefined') css.highlights.set('code-found', new Highlight(...ranges.current))
    return () => { css.highlights?.delete('code-found'); css.highlights?.delete('code-here') }
  }, [words, again]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const r = ranges.current[state.at], css = CSS as typeof CSS & { highlights?: Map<string, unknown> }, el = box.current
    if (!r || !el) return
    if (css.highlights && typeof Highlight !== 'undefined') css.highlights.set('code-here', new Highlight(r))
    const a = r.getBoundingClientRect(), b = el.getBoundingClientRect()
    if (a.top < b.top + 40 || a.bottom > b.bottom - 20) el.scrollTop += a.top - b.top - b.height / 2
  }, [state]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, go: (d: number) => setState(s => ({ ...s, at: s.n ? (s.at + d + s.n) % s.n : 0 })) }
}

/** What to find, how many there are, and the one before and after. */
export function FindBox({ value, onChange, marks, label }: { value: string; onChange: (v: string) => void; marks: ReturnType<typeof useMarks>; label: string }) {
  const step = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); marks.go(e.shiftKey ? -1 : 1) } }
  return (
    <span className="code-find">
      <SearchField size="s" value={value} onChange={onChange} placeholder="Find" aria-label={label} onKeyDown={step} />
      {value.trim() && <>
        <span className="faint" role="status">{marks.n ? `${marks.at + 1} of ${marks.n}` : 'None'}</span>
        <IconButton small label="The one before" disabled={!marks.n} onClick={() => marks.go(-1)}><ChevronUp size={14} /></IconButton>
        <IconButton small label="The next one" disabled={!marks.n} onClick={() => marks.go(1)}><ChevronDown size={14} /></IconButton>
      </>}
    </span>
  )
}
