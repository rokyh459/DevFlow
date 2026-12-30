import React, { useEffect, useMemo, useState } from 'react'
import { ChevronRight, File, FileCode2, FileCog, FileImage, FileJson, FileLock2, FileText, Folder, FolderOpen } from 'lucide-react'
import type { TreeItem } from '@devflow/core/github/reads'
import { ScrollArea } from '@devflow/ui'
import { Thumb } from '../layout/Thumb'
import { repoPicture } from './RepoPicture'
import './code.css'

export const IMAGE = /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp)$/i
export const parent = (path: string) => path.split('/').slice(0, -1).join('/')
export const nameOf = (path: string) => path.split('/').pop() ?? path

/** A file's kind, by its name: the icon and colour it is listed with. */
export function fileKind(path: string): { Icon: typeof File; tone: string } {
  const n = nameOf(path).toLowerCase(), ext = n.includes('.') ? n.split('.').pop()! : ''
  if (/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|cargo\.lock|.*\.lock)$/.test(n)) return { Icon: FileLock2, tone: 'faint' }
  if (n.startsWith('.') || /^(dockerfile|makefile|license|licence)$/.test(n) || ['yml', 'yaml', 'toml', 'ini', 'env', 'cfg', 'conf'].includes(ext)) return { Icon: FileCog, tone: 'tone-muted' }
  if (IMAGE.test(n)) return { Icon: FileImage, tone: 'tone-violet' }
  if (['md', 'mdx', 'markdown', 'txt', 'rst'].includes(ext)) return { Icon: FileText, tone: 'tone-blue' }
  if (['json', 'jsonc'].includes(ext)) return { Icon: FileJson, tone: 'tone-amber' }
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rs', 'go', 'java', 'kt', 'rb', 'php', 'c', 'h', 'cpp', 'cs', 'swift', 'sh', 'vue', 'svelte'].includes(ext)) return { Icon: FileCode2, tone: 'tone-green' }
  if (['css', 'scss', 'less', 'html'].includes(ext)) return { Icon: FileCode2, tone: 'tone-accent' }
  return { Icon: File, tone: 'faint' }
}

/**
 * The repo's folders beside an open file, as on github.com: the folders on the way to it are open, the file is
 * marked, and any folder opens in place.
 */
export function FileTree({ repo, items, path, onOpen, unfolded }: { repo: string; items: TreeItem[]; path: string; onOpen: (path: string) => void; /** Every folder starts open, for the few files of a skill. */ unfolded?: boolean }) {
  const children = useMemo(() => {
    const out = new Map<string, TreeItem[]>()
    for (const i of items) { const p = parent(i.path); const l = out.get(p) ?? []; l.push(i); out.set(p, l) }
    for (const l of out.values()) l.sort((a, b) => Number(b.type === 'tree') - Number(a.type === 'tree') || nameOf(a.path).localeCompare(nameOf(b.path)))
    return out
  }, [items])
  const ancestors = (p: string) => p.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))
  const [open, setOpen] = useState<Set<string>>(() => new Set(unfolded ? items.filter(i => i.type === 'tree').map(i => i.path) : ancestors(path)))
  useEffect(() => { setOpen(o => new Set([...o, ...ancestors(path)])) }, [path])
  const current = React.useRef<HTMLButtonElement>(null)
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest' }) }, [path])
  const toggle = (p: string) => setOpen(o => { const n = new Set(o); if (n.has(p)) n.delete(p); else n.add(p); return n })
  const rows = (folder: string, depth: number): React.ReactNode[] => (children.get(folder) ?? []).flatMap(i => {
    const name = nameOf(i.path), isFolder = i.type === 'tree', expanded = open.has(i.path), here = i.path === path
    const kind = isFolder ? null : fileKind(i.path)
    const row = (
      <li key={i.path} role="treeitem" aria-expanded={isFolder ? expanded : undefined} aria-selected={here || undefined}>
        <button type="button" ref={here ? current : undefined} className={`gh-tree-row${here ? ' here' : ''}`} style={{ paddingLeft: `calc(${depth} * 0.875rem + var(--s-2))` }}
          onClick={() => (isFolder ? toggle(i.path) : onOpen(i.path))}>
          {isFolder ? <ChevronRight size={13} className={`gh-tree-chev${expanded ? ' open' : ''}`} aria-hidden="true" /> : <span className="gh-tree-chev" />}
          {kind ? <Thumb className="small" picture={repoPicture(repo, i)} icon={<kind.Icon size={15} className={`gh-file-icon ${kind.tone}`} />} /> : expanded ? <FolderOpen size={15} className="gh-folder" aria-hidden="true" /> : <Folder size={15} className="gh-folder" aria-hidden="true" />}
          <span className="gh-tree-name">{name}</span>
        </button>
      </li>
    )
    return isFolder && expanded ? [row, ...rows(i.path, depth + 1)] : [row]
  })
  return (
    <nav className="gh-tree" aria-label="Files">
      <ScrollArea className="gh-tree-scroll" innerClassName="gh-tree-inner" focusable={false}>
        <ul role="tree">{rows('', 0)}</ul>
      </ScrollArea>
    </nav>
  )
}
