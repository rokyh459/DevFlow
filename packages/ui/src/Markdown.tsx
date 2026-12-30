import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { Marked } from 'marked'
import DOMPurify from 'dompurify'
import { linkKeys, projectKeys, readLink } from '@devflow/core/model/links'

// Links from notes open in a new tab and never get the opener.
DOMPurify.addHook('afterSanitizeAttributes', node => {
  // Those to a task, doc or note open here (app/links.ts).
  if (node.tagName === 'A' && node.getAttribute('href') && !readLink(node.getAttribute('href')!)) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noreferrer noopener')
  }
})

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// Raw HTML in a note is shown as text, never parsed as markup.
const md = new Marked({ gfm: true, breaks: true, async: false, renderer: { html: ({ text }) => escapeHtml(text) } })

/** Markdown (GitHub flavour) to sanitised HTML. Notes come from teammates and agents, so nothing is trusted. */
/** `soft`: a line that only wraps in the file goes on, as in a document; in a note each line break counts. */
export const renderMarkdown = (source: string, soft = false) =>
  DOMPurify.sanitize(md.parse(source, { breaks: !soft }) as string, {
    FORBID_TAGS: ['style', 'form'],
    FORBID_ATTR: ['style'],
  })

export function Markdown({ source, soft, className = '', onDoubleClick, onTick }: { source: string; soft?: boolean; className?: string; onDoubleClick?: () => void; /** Its checkboxes can be ticked: which of them, out of how many. */ onTick?: (index: number, on: boolean, total: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const keys = useSyncExternalStore(projectKeys.subscribe, projectKeys.get)
  const html = useMemo(() => linkKeys(renderMarkdown(source, soft), keys), [source, soft, keys])
  const checks = () => [...box.current!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
  const ticks = !!onTick
  // Marked writes them disabled, and without a name.
  useEffect(() => { if (ticks) checks().forEach(c => { c.disabled = false; c.setAttribute('aria-label', [...c.parentElement!.childNodes].filter(n => !/^(UL|OL)$/.test(n.nodeName)).map(n => n.textContent).join('').trim() || 'To do') }) }, [html, ticks])
  return <div ref={box} className={`markdown ${className}`} data-ticks={ticks || undefined} onDoubleClick={onDoubleClick && (e => { if (!(e.target as Element).matches('input, a, a *')) onDoubleClick() })}
    onClick={onTick && (e => {
      const at = checks().indexOf(e.target as HTMLInputElement)
      // What it shows comes from the text, once that has changed.
      if (at >= 0) { const on = (e.target as HTMLInputElement).checked; e.preventDefault(); onTick(at, on, checks().length) }
    })} dangerouslySetInnerHTML={{ __html: html }} />
}
