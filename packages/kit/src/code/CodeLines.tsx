import React, { useEffect, useState } from 'react'
import { highlightCode } from '@devflow/core/docs/highlight'
import { languageOf } from '@devflow/core/github/diff'
import { ScrollArea } from '@devflow/ui'
import './code.css'

/** Text with line numbers, coloured when highlight.js knows the language. */
export function CodeLines({ text, path }: { text: string; path: string }) {
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setHtml(null)
    // Very long files stay plain: colouring them would freeze the page for a moment.
    if (text.length < 300_000) highlightCode(text, languageOf(path)).then(h => { if (live) setHtml(h) }, () => {})
    return () => { live = false }
  }, [text, path])
  const count = text.split('\n').length
  return (
    <ScrollArea axis="x" className="gh-code-scroll" innerClassName="gh-code-lines" focusable={false}>
      <pre className="gh-gutter" aria-hidden="true">{Array.from({ length: count }, (_, i) => i + 1).join('\n')}</pre>
      {html !== null ? <pre className="gh-source"><code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /></pre> : <pre className="gh-source"><code>{text}</code></pre>}
    </ScrollArea>
  )
}
