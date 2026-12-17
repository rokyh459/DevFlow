import React, { useEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { github, splitRepo } from '../../core/github/client'
import { EmptyState, Skeleton } from '../../ui'
import { Markdown } from '../../ui/Markdown'

const cache = new Map<string, string | null>()
/** Folders up and down: a/b/../c → a/c. */
const tidy = (path: string) => path.split('/').reduce<string[]>((out, part) => (part === '..' ? out.slice(0, -1) : part === '.' || !part ? out : [...out, part]), []).join('/')
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A repo path from an image or link GitHub left relative, or pointed at the repo's own files. */
function repoPath(url: string, repo: string, folder = ''): { path: string; ref?: string } | null {
  if (!url || /^(#|mailto:|data:|blob:)/i.test(url)) return null
  const bare = url.split(/[?#]/)[0]
  if (!/^[a-z]+:\/\//i.test(url) && !url.startsWith('/')) return { path: tidy(folder ? `${folder}/${bare}` : bare) }
  const own = new RegExp(`^(?:https://github\\.com)?/${esc(repo)}/(?:raw|blob)/([^/]+)/(.+)$`, 'i').exec(bare)
    ?? new RegExp(`^https://raw\\.githubusercontent\\.com/${esc(repo)}/([^/]+)/(.+)$`, 'i').exec(bare)
  return own ? { ref: own[1], path: decodeURIComponent(own[2]) } : null
}

/**
 * A Markdown file the way github.com shows it: GitHub renders it (HTML, tables, alignment, badges); DevFlow only
 * sanitises it and points relative images and links at the repo, from the file's own folder. A private repo's
 * images load with your sign-in. With no path, the repo's README.
 */
export function RenderedMarkdown({ repo, refName, path, isPrivate, fallback, className = 'card readme' }: {
  repo: string; refName: string | null; path?: string; isPrivate: boolean; fallback: string | null; className?: string
}) {
  const key = `${repo}:${refName ?? ''}:${path ?? ''}`
  const [html, setHtml] = useState<string | null | undefined>(cache.get(key))
  const [failed, setFailed] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const folder = path ? path.split('/').slice(0, -1).join('/') : ''
  useEffect(() => {
    let live = true
    setHtml(cache.get(key)); setFailed(false)
    github().then(gh => (path ? gh.fileHtml(splitRepo(repo), path, refName ?? undefined) : gh.readmeHtml(splitRepo(repo))))
      .then(h => { const html = h && h.trimStart().startsWith('{') ? null : h; cache.set(key, html); if (live) setHtml(html) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [key])
  const clean = html ? DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'], ADD_ATTR: ['align', 'valign', 'target'] }) : ''

  useEffect(() => {
    const root = box.current
    if (!root || !clean) return
    const urls: string[] = []
    const ref = refName ?? 'HEAD'
    for (const img of root.querySelectorAll('img')) {
      const own = repoPath(img.getAttribute('src') ?? '', repo, folder)
      if (!own) continue
      if (!isPrivate) { img.src = `https://raw.githubusercontent.com/${repo}/${own.ref ?? ref}/${own.path}`; continue }
      img.removeAttribute('src')
      github().then(gh => gh.rawFile(splitRepo(repo), own.path, own.ref ?? refName ?? undefined)).then(b => {
        if (!b) return
        const u = URL.createObjectURL(own.path.endsWith('.svg') ? new Blob([b], { type: 'image/svg+xml' }) : b)
        urls.push(u); img.src = u
      }, () => {})
    }
    for (const a of root.querySelectorAll('a')) {
      const href = a.getAttribute('href') ?? ''
      if (href.startsWith('#')) { a.removeAttribute('target'); continue }
      const own = repoPath(href, repo, folder)
      if (own && !/^https?:/.test(href)) a.href = `https://github.com/${repo}/blob/${own.ref ?? ref}/${own.path}`
      a.target = '_blank'; a.rel = 'noreferrer noopener'
    }
    return () => urls.forEach(u => URL.revokeObjectURL(u))
  }, [clean, repo, refName, isPrivate, folder])

  // GitHub prefixes heading ids with user-content-, while its links keep the short form.
  const jump = (e: React.MouseEvent) => {
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href')
    if (!href?.startsWith('#')) return
    e.preventDefault()
    const id = CSS.escape(decodeURIComponent(href.slice(1)))
    box.current?.querySelector(`#user-content-${id}, #${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (html === undefined && !failed) return <div className={className}><Skeleton rows={6} /></div>
  if ((failed || !html) && fallback) return <div className={className}>{failed && <p className="notice amber">GitHub couldn’t render this just now, so this is a plain version.</p>}<Markdown source={fallback} /></div>
  if (!html) return <EmptyState art="docs" title="No README">This repo has no README on its default branch.</EmptyState>
  return <div ref={box} className={`${className} gh-markdown markdown`} onClick={jump} dangerouslySetInnerHTML={{ __html: clean }} />
}
