import React, { useEffect, useMemo, useState } from 'react'
import { BookMarked, ChevronRight, Copy, FolderOpen, Search, Download, ExternalLink, File, FileCode2, FileCog, FileImage, FileJson, FileLock2, FilePlus, FileText, Folder, History, Pencil, Trash2 } from 'lucide-react'
import { languageOf } from '../../core/github/diff'
import { commits as readCommits, file as readFile, folderCommits, readKey, tree as readTree, type FileContent, type TreeItem } from '../../core/github/reads'
import type { RepoSnapshot } from '../../core/github/repo'
import type { Project } from '../../core/model/schemas'
import { highlightCode } from '../../core/docs/highlight'
import { base64ToBytes, github, splitRepo } from '../../core/github/client'
import type { Commit } from '../../core/github/repo'
import { downloadFiles } from '../../app/downloads'
import { ago, plural } from '../../app/format'
import { repoAct } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { setParam, setParams, useRoute } from '../../app/router'
import { Thumb } from '../../app/Thumb'
import { repoPicture } from './RepoPicture'
import { PanelIcon, Avatar, Button, ButtonLink, Checkbox, Dropdown, Ghost, ScrollArea, EmptyState, Field, IconButton, Input, Segmented, TextArea, WindowForm, openWindow, useGhosted, useTicks } from '../../ui'
import { COMMITS } from '../../app/samples'
import { RenderedMarkdown, renderMarkdown } from './Readme'
import { FILE, lastOf, treeAround } from './samples'
import { newPull } from './NewPull'
import { copy } from './lists'
import { Author } from './rows'
import { usePages, useRead } from './useRead'
import { ScopeNotice } from './ScopeNotice'
import './code.css'

const TREE_KEY = 'devflow-code-tree'
const IMAGE = /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp)$/i
const MARKDOWN = /\.(md|markdown|mdx)$/i
const README = /^readme(\.(md|markdown|txt))?$/i
const size = (n: number | null) => (n === null ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const parent = (path: string) => path.split('/').slice(0, -1).join('/')
const nameOf = (path: string) => path.split('/').pop() ?? path
const mime = (path: string) => (/\.svg$/i.test(path) ? 'image/svg+xml' : `image/${(/\.(\w+)$/.exec(path)?.[1] ?? 'png').toLowerCase().replace('jpg', 'jpeg')}`)

/** The repo's files at any branch, tag or commit: folders, then a file with its text, picture or rendered markdown. */
export function Code({ project, snap }: { project: Project; snap: RepoSnapshot }) {
  const route = useRoute()
  const ref = route.params.get('ref') || snap.defaultBranch || 'HEAD'
  const path = route.params.get('path') ?? ''
  const tree = useRead(readKey(snap.repo, 'tree', ref, snap.at), () => readTree(snap.repo, ref))
  const items = tree.data?.items ?? [], shown = tree.loading ? treeAround(path) : items
  const here = items.find(i => i.path === path)
  // Until the files are in, a name with an ending is taken for a file: it is read at the same time as them.
  const isFile = here ? here.type === 'blob' : tree.loading && /[^/.]\.\w+$/.test(path)
  const go = (p: string) => setParam('path', p || null)
  const isBranch = snap.branches.some(b => b.name === ref)
  const [treeOpen, setTreeOpen] = useState(() => localStorage.getItem(TREE_KEY) !== 'hidden')
  const toggleTree = () => setTreeOpen(o => { localStorage.setItem(TREE_KEY, o ? 'hidden' : 'shown'); return !o })
  // Every file, to find one by name; a huge repo lists its first few thousand.
  const files = useMemo(() => items.filter(i => i.type === 'blob').slice(0, 3000).map(i => ({ value: i.path, label: nameOf(i.path), description: parent(i.path) || undefined, keywords: i.path })), [items])
  if (tree.error) return <p className="notice amber">{tree.error} <button type="button" className="link-btn" onClick={tree.reload}>Try again</button></p>
  return (
    <div className="stack gh-code">
      <div className="toolbar gh-path-bar">
        <nav className="gh-crumbs" aria-label="Folder">
          <button type="button" className="gh-crumb root" onClick={() => go('')} aria-current={path ? undefined : 'page'}><BookMarked size={14} aria-hidden="true" />{snap.repo.split('/')[1]}</button>
          {path.split('/').filter(Boolean).map((part, i, all) => {
            const to = all.slice(0, i + 1).join('/')
            return <React.Fragment key={to}><span className="gh-crumb-sep" aria-hidden="true">/</span>{i === all.length - 1 ? <span className="gh-crumb" aria-current="page">{part}</span> : <button type="button" className="gh-crumb" onClick={() => go(to)}>{part}</button>}</React.Fragment>
          })}
          {path && <IconButton small label="Copy the path" onClick={() => void copy(path, 'the path')}><Copy size={13} /></IconButton>}
        </nav>
        <div className="gh-path-actions">
          <Dropdown<string> size="s" className="gh-find-file" label="Go to a file" placeholder="Go to file" value={null} searchable searchPlaceholder="Find a file by name…" icon={<Search size={14} />}
            emptyText="No file has that name" options={files} onChange={p => p && go(p)} />
          {snap.canPush && isBranch && (!here || here.type === 'tree') && <Button small icon={<FilePlus size={14} />} onClick={() => editFile(project, snap, ref, { folder: path })}>New file</Button>}
          {!isFile && items.length > 0 && <IconButton small label={path ? 'Download this folder' : 'Download the code as .zip'} onClick={() => (path ? void saveFolder(snap, items, path, !!tree.data?.truncated) : saveRepo(snap, ref))}><Download size={14} /></IconButton>}
          <IconButton small label="Open on GitHub" onClick={() => window.open(`${snap.url}/${here?.type === 'blob' ? 'blob' : 'tree'}/${encodeURIComponent(ref)}/${path.split('/').map(encodeURIComponent).join('/')}`, '_blank', 'noopener')}><ExternalLink size={14} /></IconButton>
        </div>
      </div>
      {!tree.loading && !items.length ? <EmptyState art="repo" title="No files">This branch has no files yet.</EmptyState>
        : isFile ? (
          <div className={`gh-file-layout${treeOpen ? '' : ' tree-hidden'}`}>
            {treeOpen && <Ghost on={tree.loading}><FileTree repo={snap.repo} items={shown} path={path} onOpen={go} /></Ghost>}
            <FileView project={project} snap={snap} refName={ref} path={path} editable={snap.canPush && isBranch}
              treeToggle={<IconButton small label={treeOpen ? 'Hide the files' : 'Show the files'} aria-pressed={treeOpen} onClick={() => toggleTree()}><PanelIcon open={treeOpen} /></IconButton>} />
          </div>
        )
          : path && !here && !tree.loading ? <EmptyState art="repo" title="Not on this branch">{path} isn’t on {ref}. <button type="button" className="link-btn" onClick={() => go('')}>Go to the top</button></EmptyState>
            : <Ghost on={tree.loading}><Folder_ items={shown} path={path} truncated={!!tree.data?.truncated} snap={snap} refName={ref} onOpen={go} /></Ghost>}
    </div>
  )
}

const bytesOf = async (repo: string, sha: string) => base64ToBytes(await (await github()).getBlob(splitRepo(repo), sha, true))
const saveFile = (snap: RepoSnapshot, path: string, sha: string) => downloadFiles(nameOf(path), () => [{ path: nameOf(path), read: () => bytesOf(snap.repo, sha) }])
/** GitHub packs a whole branch itself. */
const saveRepo = (snap: RepoSnapshot, ref: string) => { window.open(`${snap.url}/archive/${ref.split('/').map(encodeURIComponent).join('/')}.zip`, '_blank', 'noopener') }
/** GitHub packs no folder by itself, so its files are read one by one; each is a request, of which there are 5,000 an hour. */
const MAX_FILES = 1000
const saveFolder = (snap: RepoSnapshot, items: TreeItem[], folder: string, truncated: boolean) => savePicked(snap, items, folder, i => i.path.startsWith(`${folder}/`), nameOf(folder), truncated)
/** What `wanted` says yes to, with its folders as they are inside `folder`. */
const savePicked = (snap: RepoSnapshot, items: TreeItem[], folder: string, wanted: (i: TreeItem) => boolean, name: string, truncated: boolean) => downloadFiles(name, () => {
  const files = items.filter(i => i.type === 'blob' && wanted(i))
  if (truncated || files.length > MAX_FILES) throw new Error('there are too many files. Download the whole code from the top folder instead.')
  return files.map(f => ({ path: folder ? f.path.slice(folder.length + 1) : f.path, size: f.size ?? 0, read: () => bytesOf(snap.repo, f.sha) }))
}, { zip: true })

/** A file's kind, by its name: the icon and colour it is listed with. */
function fileKind(path: string): { Icon: typeof File; tone: string } {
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

function Folder_({ items, path, truncated, snap, refName, onOpen }: { items: TreeItem[]; path: string; truncated: boolean; snap: RepoSnapshot; refName: string; onOpen: (path: string) => void }) {
  const inside = useMemo(() => items.filter(i => parent(i.path) === path).sort((a, b) => Number(b.type === 'tree') - Number(a.type === 'tree') || a.path.localeCompare(b.path)), [items, path])
  // What each folder holds: its files and their size, counted from the whole tree.
  const holds = useMemo(() => {
    const out = new Map<string, { files: number; bytes: number }>()
    for (const i of items) {
      if (i.type !== 'blob') continue
      for (let p = parent(i.path); p && p.length >= path.length; p = parent(p)) {
        const h = out.get(p) ?? { files: 0, bytes: 0 }
        h.files++; h.bytes += i.size ?? 0
        out.set(p, h)
        if (parent(p) === path) break
      }
    }
    return out
  }, [items, path])
  const ticks = useTicks<TreeItem>({ items: inside, idOf: i => i.path, noun: ['item', 'items'], actions: () => [{ id: 'download', label: 'Download', icon: <Download size={15} />, run: async (some, clear) => {
    const [one] = some, single = some.length === 1 && one.type === 'blob'
    if (await (single ? saveFile(snap, one.path, one.sha) : savePicked(snap, items, some.length === 1 ? one.path : path, i => some.some(s => i.path === s.path || i.path.startsWith(`${s.path}/`)), some.length === 1 ? nameOf(one.path) : nameOf(path) || snap.repo.split('/')[1], truncated))) clear()
  } }] })
  useEffect(() => ticks.clear(), [path, refName]) // eslint-disable-line react-hooks/exhaustive-deps
  const last = useRead(readKey(snap.repo, 'folder-commits', refName, path, snap.at), () => folderCommits(snap.repo, refName, path, inside.map(i => i.path)), lastOf(inside.map(i => i.path)))
  const readme = inside.find(i => i.type === 'blob' && README.test(nameOf(i.path)))
  const waiting = !last.data && !last.error, head = waiting ? lastOf([]).head : last.data?.head
  return <>
    {truncated && <p className="notice amber">The repo is too big to list in one go: some files may be missing here. Open them on GitHub.</p>}
    {ticks.all}
    <div className="gh-files">
      <div className="gh-files-head">
        <Ghost on={waiting}>{head ? <>
          <Avatar login={head.login} />
          <strong className="gh-files-who">{head.author ?? 'Someone'}</strong>
          <button type="button" className="gh-files-msg" onClick={() => setParam('commit', head.sha)}>{head.message}</button>
          <span className="page-spacer" />
          <span className="key">{head.sha.slice(0, 7)}</span>
          <span className="faint">{ago(head.date)}</span>
          <Button small variant="ghost" icon={<History size={13} />} onClick={() => setParams({ show: 'commits' })}>{plural(last.data?.total ?? snap.details?.totalCommits ?? 100, 'commit')}</Button>
        </> : <span className="faint">{plural(inside.length, 'item')}</span>}</Ghost>
      </div>
      {path && <div className="gh-file"><button type="button" className="row-open" aria-label="Up a folder" onClick={() => onOpen(parent(path))} /><span /><Folder size={16} className="gh-folder" aria-hidden="true" /><span className="gh-file-name">..</span></div>}
      {inside.map(i => {
        const c = last.data?.byPath[i.path]
        const kind = i.type === 'tree' ? null : fileKind(i.path)
        const h = holds.get(i.path)
        return (
          <div key={i.path} className="gh-file">
            <button type="button" className="row-open" aria-label={`Open ${nameOf(i.path)}`} onClick={() => onOpen(i.path)} />
            {ticks.box(i)}
            {kind ? <Thumb picture={repoPicture(snap.repo, i)} icon={<kind.Icon size={16} className={`gh-file-icon ${kind.tone}`} />} /> : <Folder size={16} className="gh-folder" aria-hidden="true" />}
            <span className="gh-file-name">{nameOf(i.path)}</span>
            <span className="gh-file-commit">{c ? <button type="button" onClick={() => setParam('commit', c.sha)}>{c.message}</button> : !last.data && !last.error ? <span className="gh-ph" style={{ width: `${35 + ((i.path.length * 37) % 45)}%` }} /> : null}</span>
            <span className="gh-file-size faint">{i.type === 'blob' ? size(i.size) : i.type === 'commit' ? 'submodule' : h ? `${plural(h.files, 'file')} · ${size(h.bytes)}` : ''}</span>
            <span className="gh-file-when faint">{c ? ago(c.date) : ''}</span>
          </div>
        )
      })}
    </div>
    {ticks.dock}
    {readme && <ReadmeOf snap={snap} refName={refName} path={readme.path} />}
  </>
}

function ReadmeOf({ snap, refName, path }: { snap: RepoSnapshot; refName: string; path: string }) {
  const f = useRead(readKey(snap.repo, 'file', refName, path, snap.at), () => readFile(snap.repo, path, refName), FILE(path))
  const rendered = MARKDOWN.test(path)
  if (f.data ? !f.data.text : f.error && !rendered) return null
  return (
    <section className="card gh-readme-card"><header className="gh-file-head"><File size={14} /><span>{nameOf(path)}</span></header>
      {rendered ? <RenderedMarkdown repo={snap.repo} refName={refName} path={path} isPrivate={snap.private} fallback={f.data?.text ?? null} className="gh-readme-body" />
        : <div className="gh-readme-body"><Ghost on={!f.data}><pre className="gh-plain">{f.data?.text ?? FILE(path).text}</pre></Ghost></div>}
    </section>
  )
}

function FileView({ project, snap, refName, path, editable, treeToggle }: { project: Project; snap: RepoSnapshot; refName: string; path: string; editable: boolean; treeToggle?: React.ReactNode }) {
  const f = useRead(readKey(snap.repo, 'file', refName, path, snap.at), () => readFile(snap.repo, path, refName), FILE(path))
  const [mode, setMode] = useState<'preview' | 'code'>('preview')
  const [history, setHistory] = useState(false), ghosted = useGhosted()
  const data = f.data
  const md = MARKDOWN.test(path)
  // Asked for along with the text, so it doesn't wait for its turn after it.
  useEffect(() => { if (md && !ghosted) renderMarkdown(snap.repo, refName, path).catch(() => {}) }, [md, snap.repo, refName, path])
  if (f.error) return <p className="notice amber">{f.error} <button type="button" className="link-btn" onClick={f.reload}>Try again</button></p>
  if (!data) return <Ghost><FileView project={project} snap={snap} refName={refName} path={path} editable={editable} treeToggle={treeToggle} /></Ghost>
  const lines = data.text?.split('\n').length ?? 0
  const raw = `${snap.url}/raw/${encodeURIComponent(refName)}/${path.split('/').map(encodeURIComponent).join('/')}`
  return (
    <Ghost on={false}><section className="card gh-file-card">
      <header className="gh-file-head">
        {treeToggle ?? <File size={14} />}
        <span className="gh-file-name">{nameOf(path)}</span>
        <span className="faint">{data.text !== null && `${plural(lines, 'line')} · `}{size(data.size)}</span>
        <span className="page-spacer" />
        {md && data.text !== null && <Segmented size="s" label="Show" value={mode} onChange={setMode} options={[{ value: 'preview', label: 'Preview' }, { value: 'code', label: 'Code' }]} />}
        <Button small variant="ghost" icon={<History size={13} />} aria-pressed={history} onClick={() => setHistory(h => !h)}>History</Button>
        <ButtonLink size="s" variant="ghost" href={raw} target="_blank" rel="noreferrer" icon={<ExternalLink size={13} />}>Raw</ButtonLink>
        <IconButton small label="Download" onClick={() => void saveFile(snap, path, data.sha)}><Download size={14} /></IconButton>
        {data.text !== null && <IconButton small label="Copy the text" onClick={() => void copy(data.text!, 'the file')}><Copy size={14} /></IconButton>}
        {editable && data.text !== null && <IconButton small label="Edit" onClick={() => editFile(project, snap, refName, { file: data })}><Pencil size={14} /></IconButton>}
        {editable && <IconButton small label="Delete the file" onClick={() => deleteFile(project, refName, path)}><Trash2 size={14} /></IconButton>}
      </header>
      {history && <FileHistory snap={snap} refName={refName} path={path} />}
      {data.text === null ? (IMAGE.test(path) && data.base64
        ? <div className="gh-image"><img src={`data:${mime(path)};base64,${data.base64}`} alt={nameOf(path)} /></div>
        : <p className="gh-binary muted">A binary file, not shown here. <button type="button" className="link-btn" onClick={() => void saveFile(snap, path, data.sha)}>Download it</button></p>)
        : IMAGE.test(path) && /\.svg$/i.test(path) && mode === 'preview' ? <div className="gh-image"><img src={`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(data.text)))}`} alt={nameOf(path)} /></div>
          : md && mode === 'preview' ? <RenderedMarkdown repo={snap.repo} refName={refName} path={path} isPrivate={snap.private} fallback={data.text} className="gh-readme-body" />
            : <CodeLines text={data.text} path={path} />}
    </section></Ghost>
  )
}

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

function FileHistory({ snap, refName, path }: { snap: RepoSnapshot; refName: string; path: string }) {
  const pages = usePages(readKey(snap.repo, 'history', refName, path, snap.at), page => readCommits(snap.repo, refName, page, path), COMMITS.slice(0, 3))
  const ticks = useTicks<Commit>({ items: pages.loaded ? pages.items : [], idOf: c => c.sha, noun: ['commit', 'commits'], name: `History of ${nameOf(path)}`, table: { Commit: c => c.sha, Message: c => c.message, Author: c => c.author ?? '', Date: c => new Date(c.date) } })
  if (pages.error) return <p className="notice amber">{pages.error}</p>
  if (!pages.loaded) return <Ghost><FileHistory snap={snap} refName={refName} path={path} /></Ghost>
  return (
    <Ghost on={false}><div className="stack">{ticks.all}<div className="gh-history rows">
      {pages.items.map(c => (
        <div key={c.sha} className="row gh-row">
          <button type="button" className="row-open" aria-label={`Open commit ${c.sha.slice(0, 7)}`} onClick={() => setParam('commit', c.sha)} />
          {ticks.box(c)}
          <Author commit={c} />
          <div className="gh-main"><span className="row-title">{c.message.split('\n')[0]}</span><span className="faint">{c.author} · {ago(c.date)}</span></div>
          <div className="row-meta"><span className="key">{c.sha.slice(0, 7)}</span></div>
        </div>
      ))}
      {pages.more && <Button small variant="ghost" loading={pages.busy} onClick={pages.loadMore}>Load more</Button>}
    </div>{ticks.dock}</div></Ghost>
  )
}

const deleteFile = (project: Project, branch: string, path: string) =>
  confirmAction(`Delete ${nameOf(path)}?`, `It is deleted on ${branch} with a commit. Its history stays.`, 'Delete file', async () => {
    if (await repoAct('files.commit', { projectId: project.id, branch, message: `Delete ${path}`, files: [{ path, content: null }] })) setParam('path', parent(path) || null)
  })

/** Edit a file (or write a new one) and commit it to the branch, or to a new branch with a pull request. */
export function editFile(project: Project, snap: RepoSnapshot, branch: string, at: { file?: FileContent; folder?: string }) {
  openWindow(close => <EditFile project={project} snap={snap} branch={branch} file={at.file} folder={at.folder ?? ''} close={close} />, { icon: <Pencil size={16} /> })
}

function EditFile({ project, snap, branch, file, folder, close }: { project: Project; snap: RepoSnapshot; branch: string; file?: FileContent; folder: string; close: () => void }) {
  const [path, setPath] = useState(file?.path ?? (folder ? `${folder}/` : ''))
  const [text, setText] = useState(file?.text ?? '')
  const [message, setMessage] = useState('')
  const isDefault = branch === snap.defaultBranch
  const [viaPull, setViaPull] = useState(isDefault)
  const [newBranch, setNewBranch] = useState(`${snap.viewer}-patch-${Date.now().toString(36).slice(-4)}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = nameOf(path) || 'new file'
  const summary = message.trim() || (file ? `Update ${name}` : `Add ${name}`)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!path.trim() || path.endsWith('/')) return setError('Give the file a name.')
    setBusy(true); setError(null)
    try {
      const target = viaPull ? newBranch.trim() : branch
      if (viaPull && !(await repoAct('branch.create', { projectId: project.id, name: target, from: branch }))) return setError('The branch couldn’t be made.')
      const files = [{ path: path.trim(), content: text.endsWith('\n') || !text ? text : `${text}\n` }, ...(file && file.path !== path.trim() ? [{ path: file.path, content: null }] : [])]
      if (!(await repoAct('files.commit', { projectId: project.id, branch: target, message: summary, files }))) return setError('GitHub didn’t take the commit.')
      close()
      if (viaPull) await newPull(project, snap, { base: branch, head: target, commits: [{ sha: '', message: summary, url: '', author: null, date: '' }] })
      else setParams({ ref: branch === snap.defaultBranch ? null : branch, path: path.trim() })
    } finally { setBusy(false) }
  }
  return (
    <WindowForm title={file ? `Edit ${nameOf(file.path)}` : 'New file'} name={name} size="l" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{viaPull ? 'Commit and open a pull request' : `Commit to ${branch}`}</Button></>}>
      <div className="form-grid">
        {path.startsWith('.github/workflows/') && <ScopeNotice scope="workflow">Changing a workflow file needs GitHub’s workflow permission.</ScopeNotice>}
        <Field label="File"><Input value={path} onChange={e => setPath(e.target.value)} placeholder="folder/name.ts" className="mono" autoFocus={!file} /></Field>
        <Field label="Text"><TextArea className="gh-editor mono" value={text} onChange={e => setText(e.target.value)} rows={18} spellCheck={false} autoFocus={!!file} /></Field>
        <Field label="Commit message" hint={`Empty: “${summary}”.`}><Input value={message} onChange={e => setMessage(e.target.value)} placeholder={summary} /></Field>
        <div>
          <Checkbox checked={viaPull} onChange={setViaPull} label="Commit to a new branch and open a pull request" />
          {isDefault && !viaPull && <p className="field-hint">{branch} is the default branch: the commit goes straight in.</p>}
        </div>
        {viaPull && <Field label="New branch"><Input value={newBranch} onChange={e => setNewBranch(e.target.value)} className="mono" /></Field>}
        {error && <p className="notice red" role="alert">{error}</p>}
      </div>
    </WindowForm>
  )
}
