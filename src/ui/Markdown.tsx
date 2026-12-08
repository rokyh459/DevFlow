import React, { useMemo } from 'react'
import { Marked } from 'marked'
import DOMPurify from 'dompurify'

// Links from notes open in a new tab and never get the opener.
DOMPurify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noreferrer noopener')
  }
})

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// Raw HTML in a note is shown as text, never parsed as markup.
const md = new Marked({ gfm: true, breaks: true, async: false, renderer: { html: ({ text }) => escapeHtml(text) } })

/** Markdown (GitHub flavour) to sanitised HTML. Notes come from teammates and agents, so nothing is trusted. */
export const renderMarkdown = (source: string) =>
  DOMPurify.sanitize(md.parse(source) as string, {
    FORBID_TAGS: ['style', 'form'],
    FORBID_ATTR: ['style'],
  })

export function Markdown({ source, className = '', onDoubleClick }: { source: string; className?: string; onDoubleClick?: () => void }) {
  const html = useMemo(() => renderMarkdown(source), [source])
  return <div className={`markdown ${className}`} onDoubleClick={onDoubleClick} dangerouslySetInnerHTML={{ __html: html }} />
}
