import React, { useEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { github, splitRepo } from '../../core/github/client'
import { EmptyState, Skeleton } from '../../ui'
import { Markdown } from '../../ui/Markdown'

const cache = new Map<string, string | null>()
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A repo path from an image or link GitHub left relative, or pointed at the repo's own files. */
function repoPath(url: string, repo: string): { path: string; ref?: string } | null {
  if (!url || /^(#|mailto:|data:|blob:)/i.test(url)) return null
  const bare = url.split(/[?#]/)[0]
  if (!/^[a-z]+:\/\//i.test(url) && !url.startsWith('/')) return { path: bare.replace(/^\.\//, '') }
  const own = new RegExp(`^(?:https://github\\.com)?/${esc(repo)}/(?:raw|blob)/([^/]+)/(.+)$`, 'i').exec(bare)
    ?? new RegExp(`^https://raw\\.githubusercontent\\.com/${esc(repo)}/([^/]+)/(.+)$`, 'i').exec(bare)
  return own ? { ref: own[1], path: decodeURIComponent(own[2]) } : null
}

/**
 * The README the way github.com shows it: GitHub renders it (HTML, tables, alignment, badges); DevFlow only
 * sanitises it and points relative images and links at the repo. A private repo's images load with your sign-in.
 */
export function Readme({ repo, branch, isPrivate, fallback }: { repo: string; branch: string | null; isPrivate: boolean; fallback: string | null }) {
  const [html, setHtml] = useState<string | null | undefined>(cache.get(repo))
  const [failed, setFailed] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    github().then(gh => gh.readmeHtml(splitRepo(repo))).then(h => { cache.set(repo, h); if (live) setHtml(h) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [repo])
  const clean = html ? DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'], ADD_ATTR: ['align', 'valign', 'target'] }) : ''

  useEffect(() => {
    const root = box.current
    if (!root || !clean) return
    const urls: string[] = []
    const ref = branch ?? 'HEAD'
    for (const img of root.querySelectorAll('img')) {
      const own = repoPath(img.getAttribute('src') ?? '', repo)
      if (!own) continue
      if (!isPrivate) { img.src = `https://raw.githubusercontent.com/${repo}/${own.ref ?? ref}/${own.path}`; continue }
      img.removeAttribute('src')
      github().then(gh => gh.rawFile(splitRepo(repo), own.path, own.ref ?? branch ?? undefined)).then(b => {
        if (!b) return
        const u = URL.createObjectURL(own.path.endsWith('.svg') ? new Blob([b], { type: 'image/svg+xml' }) : b)
        urls.push(u); img.src = u
      }, () => {})
    }
    for (const a of root.querySelectorAll('a')) {
      const href = a.getAttribute('href') ?? ''
      if (href.startsWith('#')) { a.removeAttribute('target'); continue }
      const own = repoPath(href, repo)
      if (own && !/^https?:/.test(href)) a.href = `https://github.com/${repo}/blob/${own.ref ?? ref}/${own.path}`
      a.target = '_blank'; a.rel = 'noreferrer noopener'
    }
    return () => urls.forEach(u => URL.revokeObjectURL(u))
  }, [clean, repo, branch, isPrivate])

  // GitHub prefixes heading ids with user-content-, while its links keep the short form.
  const jump = (e: React.MouseEvent) => {
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href')
    if (!href?.startsWith('#')) return
    e.preventDefault()
    const id = CSS.escape(decodeURIComponent(href.slice(1)))
    box.current?.querySelector(`#user-content-${id}, #${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (html === undefined && !failed) return <div className="card readme"><Skeleton rows={6} /></div>
  if (failed && fallback) return <div className="card readme"><p className="notice amber">GitHub couldn’t render the README just now, so this is a plain version.</p><Markdown source={fallback} /></div>
  if (!html) return <EmptyState art="docs" title="No README">This repo has no README on its default branch.</EmptyState>
  return <div ref={box} className="card readme gh-markdown markdown" onClick={jump} dangerouslySetInnerHTML={{ __html: clean }} />
}
