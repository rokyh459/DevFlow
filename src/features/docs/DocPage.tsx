import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, ChevronDown, Download, FileText, GitPullRequest, History, MapPin, MoreHorizontal, Pencil, Printer, RotateCcw, Trash2, TriangleAlert } from 'lucide-react'
import { base64ToBytes, github } from '../../core/github/client'
import { exportMarkdownDoc } from '../../core/docs/load'
import { listedDocs } from '../../core/docs/embedded'
import { docProblems } from '../../core/docs/validate'
import { TEMPLATES } from '../../core/docs/templates'
import { deserializeRecord, pathFor } from '../../core/sync/files'
import type { Doc, Project } from '../../core/model/schemas'
import { DOC_ICONS, type DocIcon } from '../../core/docs/markdown'
import { db } from '../../database/db'
import { Page } from '../../app/Shell'
import { ago, download, personOf, useAuth } from '../../app/format'
import { act, copyLocation, inScope, placeHref, projectHref, repoAct, useBusy, useRecord, useRecords, type Scope } from '../../app/hooks'
import { PutInProject } from '../projects/PutInProject'
import { confirmAction, openForm } from '../../app/FormDialog'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { Button, EmptyState, Ghost, IconButton, Menu, PanelIcon, ScrollArea, WindowForm, openWindow, useFolded } from '../../ui'
import { DocView, FileShape, FileView } from './DocView'
import { PageFrame, type PageFrameHandle } from './PageFrame'
import { withKit } from '../../core/docs/pageKit'
import { googleAct, useGoogle } from '../../app/google'
import { driveFindMarked } from '../../core/google/api'
import { moveToPhotos, moveDocFile, placeItems } from './Docs'
import { DocEditor, type SaveState } from './editor/DocEditor'

/** Where the doc is shown: in its project, or with `scope` on the page of all docs, beside every doc that page lists. */
export function DocPage({ project, id, scope }: { project: Project | null; id: string; scope?: Scope }) {
  const me = useAuth()
  const read = useRecord('doc', id)
  const all = useRecords('doc', d => (scope ? inScope(scope, d.projectId) : d.projectId === (project?.id ?? null)), [project?.id, scope])
  // What a doc shows inside itself isn't listed beside it, unless it is the one open. A drawing is always part of a doc.
  const notes = useRecords('note', n => (scope ? inScope(scope, n.projectId) : n.projectId === (project?.id ?? null)), [project?.id, scope])
  const listed = useMemo(() => all && listedDocs(all, [...all, ...(notes ?? [])], id), [all, notes, id])
  const siblings = listed?.slice()
    // As the docs list orders them: what was written first, then the files.
    .sort((a, b) => (scope ? Number(a.format === 'file') - Number(b.format === 'file') : 0) || a.order - b.order)
  // Another doc from the list is already here with it: only the doc changes then, with no loading in between.
  const doc = read?.id === id ? read : siblings?.find(d => d.id === id) ?? (read ? undefined : read)
  const docsHref = (docId = '') => (scope ? ['inbox/docs', docId].filter(Boolean).join('/') : placeHref(project?.id ?? null, 'docs', docId))
  const page = useRef<PageFrameHandle>(null)
  const editing = useRoute().params.get('edit') === '1'
  const google = useGoogle()
  const [saving, setSaving] = useState<SaveState>({ state: 'saved' })
  const crumbs = [...(project && !scope ? [{ label: project.name, href: href(projectHref(project)) }] : []), { label: 'Docs', href: href(docsHref()) }]
  if (doc === undefined) return <Page title={<Ghost quiet>A document</Ghost>} crumbs={crumbs}><Ghost><FileShape name="doc.md" mime="" /></Ghost></Page>
  if (!doc || doc.deletedAt) return <Page title="Doc" crumbs={crumbs}><EmptyState art={doc ? 'trash' : 'missing'} title={doc ? `“${doc.title}” is in Trash` : 'This doc doesn’t exist'} actions={doc && <Button icon={<RotateCcw size={14} />} onClick={() => act('doc.restore', { id })}>Restore it</Button>} /></Page>
  // A Markdown doc is written where it is read; a web page still has its HTML beside what it shows.
  if (editing && doc.format === 'page') return <Editor key={id} doc={doc} crumbs={crumbs} />

  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doc'
  const asHtml = async () => (doc.format === 'page' ? withKit(doc.body) : exportMarkdownDoc(doc))
  const at = siblings?.findIndex(d => d.id === id) ?? -1
  const link = (d: Doc | undefined) => d && { title: d.title, href: href(docsHref(d.id)) }
  const pager = at >= 0 ? { prev: link(siblings![at - 1]), next: link(siblings![at + 1]) } : undefined
  const nav = siblings && { title: scope ? 'All docs' : project?.name ?? 'No project', heading: 'Docs', items: siblings.map(d => ({ ...link(d)!, current: d.id === id, icon: docIcon(d) })) }
  const meta = `${personOf(doc.updatedBy, me?.login)} · ${ago(doc.updatedAt)}`
  const saveFile = async () => {
    if (doc.format === 'file') { const row = await db.files.get(doc.id); if (row) download(doc.file!.name, base64ToBytes(row.data) as BlobPart, doc.file!.mime) }
    else download(`${slug}.html`, await asHtml(), 'text/html')
  }
  const print = async () => {
    if (doc.format === 'page') return page.current?.print()
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    frame.src = URL.createObjectURL(new Blob([await asHtml()], { type: 'text/html' }))
    frame.onload = () => { frame.contentWindow!.addEventListener('afterprint', () => { URL.revokeObjectURL(frame.src); frame.remove() }); frame.contentWindow!.print() }
    document.body.append(frame)
  }
  const linked = !!doc.file?.linked
  const toGoogleDocs = async () => {
    // A second copy replaces the text of the first: say so before.
    const there = (await driveFindMarked('docs', 'devflowDoc', doc.id).catch(() => []))[0]
    const go = async () => {
      const r = await googleAct<{ documentId: string }>('docs.fromDevflow', { docId: id })
      if (r && !there) await act('doc.link', { projectId: doc.projectId, fileId: r.documentId, name: doc.title, mime: 'application/vnd.google-apps.document' }, { quiet: true })
    }
    if (there) confirmAction(`Replace the text of “${there.name}”?`, 'It was copied from this doc before. Its text becomes this doc’s again: what was changed or commented in Google Docs is lost there.', 'Replace text', go)
    else await go()
  }
  const pick = (v: string) => {
    if (v === 'to-photos') { void moveToPhotos(doc); return }
    if (v === 'to-drive' || v === 'to-github') { moveDocFile(doc, v === 'to-drive' ? 'drive' : 'github'); return }
    if (v === 'gdocs') void toGoogleDocs()
    else if (v === 'google') window.open(`https://drive.google.com/open?id=${doc.file!.driveId}`, '_blank', 'noopener')
    else if (v === 'download') saveFile()
    else if (v === 'locate') copyLocation('doc', id)
    else if (v === 'md') download(`${slug}.md`, `# ${doc.title}\n\n${doc.description ? `${doc.description}\n\n` : ''}${doc.body}`, 'text/markdown')
    else if (v === 'print') print()
    else if (v === 'history') openWindow(close => <Versions doc={doc} onClose={close} />, { id: `versions-${id}`, icon: <History size={16} /> })
    else if (v === 'rename') openForm({
      title: 'Title and description', submitLabel: 'Save',
      fields: [{ key: 'title', label: 'Title', required: true, initial: doc.title }, { key: 'description', label: 'Description', initial: doc.description ?? '', placeholder: 'One sentence: what this doc is for' }],
      onSubmit: async ({ title, description }) => { await act('doc.update', { id, title, description: description.trim() }, { quiet: true }) },
    })
    else if (v === 'publish') openForm({
      title: 'Publish to the repo', description: `Opens a pull request in ${project!.repo} that adds this doc as a file.`, submitLabel: 'Open pull request',
      fields: [{ key: 'path', label: 'File', required: true, initial: `docs/${doc.format === 'file' ? doc.file!.name : `${slug}.${doc.format}`}` }],
      onSubmit: async ({ path }) => { await repoAct('doc.publish', { projectId: project!.id, docId: id, path }) },
    })
    else if (v === 'trash') act('doc.delete', { id }).then(ok => { if (ok) navigate(docsHref()) })
  }
  const shown = (
    <div className="doc-enter" key={id}>
      {doc.format === 'md' ? <DocEditor key={id} doc={doc} onState={setSaving} />
        : doc.format === 'file' ? <FileView doc={doc} onDownload={saveFile} />
        : <PageFrame ref={page} className="page-doc" html={doc.body} title={doc.title} />}
    </div>
  )
  return (
    <Page title={doc.title} crumbs={crumbs} meta={doc.format === 'md' && saving.state !== 'saved' ? SAVE_TEXT[saving.state] : `${personOf(doc.updatedBy, me?.login)} · ${ago(doc.updatedAt)}`} actions={<>
      {!doc.projectId && <PutInProject type="doc" id={id} title={doc.title} onMoved={p => { if (!scope) navigate(placeHref(p, 'docs', id)) }} />}
      {doc.format === 'page' && <Button icon={<Pencil size={13} />} onClick={() => setParam('edit', '1')}>Edit</Button>}
      <Menu label="Doc actions" placement="bottom-end" onPick={pick} items={[
        { value: 'rename', label: doc.format === 'md' ? 'Title and description' : 'Rename', icon: <Pencil size={14} /> },
        linked ? { value: 'google', label: 'Open in Google', icon: <ArrowUpRight size={14} /> } : { value: 'download', label: doc.format === 'file' ? 'Download' : 'Download as HTML', icon: <Download size={14} /> },
        ...(doc.format === 'md' ? [{ value: 'md', label: 'Download as Markdown', icon: <Download size={14} /> }] : []),
        ...(doc.format === 'md' && google?.services.includes('docs') ? [{ value: 'gdocs', label: 'Copy to Google Docs', icon: <FileText size={14} /> }] : []),
        ...(doc.format !== 'file' ? [{ value: 'print', label: 'Print or save as PDF', icon: <Printer size={14} /> }, { value: 'history', label: 'Earlier versions', icon: <History size={14} /> }] : []),
        ...(project?.repo && !linked ? [{ value: 'publish', label: 'Publish to the repo…', icon: <GitPullRequest size={14} /> }] : []),
        ...placeItems(doc, google),
        { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
        'divider', { value: 'trash', label: linked ? 'Take out of the project' : 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
      ]} trigger={p => <IconButton small label="Doc actions" {...p}><MoreHorizontal size={16} /></IconButton>} /></>}>
      {/* Every format sits in the same place: the project's docs on the left, the doc beside them. Each scrolls by itself. */}
      {/* With one doc or many, in the same place: the list coming or going must not open the doc again while it is written. */}
      <div className="doc-split">{nav && nav.items.length > 1 && <DocNav nav={nav} />}<ScrollArea key={id} className="doc-scroll">{shown}</ScrollArea></div>
    </Page>
  )
}

const SAVE_TEXT = { saving: 'Saving…', waiting: 'Not saved yet', failed: 'Couldn’t save', saved: 'Saved' } as const

/** The icon a doc gets in the docs list: its format, or for a file, what kind of file it is. */
function docIcon(d: Doc): DocIcon {
  if (d.format !== 'file') return d.format
  const m = d.file?.mime ?? '', n = d.file?.name ?? d.title
  if (m === 'application/pdf' || /\.pdf$/i.test(n)) return 'pdf'
  if (/^image\//.test(m)) return 'image'
  if (/^audio\//.test(m)) return 'audio'
  if (/^video\//.test(m)) return 'video'
  if (/csv|spreadsheet|excel/.test(m) || /\.(csv|tsv|xlsx?)$/i.test(n)) return 'sheet'
  if (m === 'application/vnd.google-apps.document') return 'md'
  return 'file'
}

/**
 * The project's docs beside the open one. A long list scrolls by itself, so it stays in reach however long the doc is.
 * Hidden, only the button that brings it back is left and the doc takes the room; every doc then opens that way.
 */
function DocNav({ nav }: { nav: NonNullable<React.ComponentProps<typeof DocView>['nav']> }) {
  const list = <ul>{nav.items.map(i => <li key={i.href}><a href={i.href} aria-current={i.current ? 'page' : undefined}><span className="doc-side-icon" dangerouslySetInnerHTML={{ __html: DOC_ICONS[i.icon ?? 'md'] }} /><span>{i.title}</span></a></li>)}</ul>
  const current = nav.items.find(i => i.current)
  const scroller = useRef<HTMLElement>(null)
  const [open, flip] = useFolded('docs:list', true)
  const side = useRef<HTMLElement>(null)
  const glide = useGlide(side, open)
  const toggle = () => { glide(); flip() }
  // The open doc is in sight, also when it was opened from somewhere else. Only the list moves, never the page.
  useLayoutEffect(() => {
    const box = scroller.current, row = box?.querySelector('[aria-current]')
    if (!box || !row) return
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect()
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2
  }, [current?.href])
  return <>
    <nav ref={side} className="doc-side" aria-label={nav.heading} data-closed={!open || undefined}>
      <div className="doc-side-head">
        <p className="doc-side-title"><BookOpen size={14} aria-hidden="true" /><span>{nav.title}</span></p>
        <IconButton small className="doc-side-toggle" label={open ? 'Hide the list of docs' : 'Show the list of docs'} tooltipSide={open ? 'bottom' : 'right'} aria-expanded={open} onClick={toggle}>
          <PanelIcon open={open} />
        </IconButton>
      </div>
      <ScrollArea className="doc-side-list" scrollerRef={scroller} focusable={false}>{list}</ScrollArea>
    </nav>
    {/* On a narrow screen the list opens from a bar above the doc instead. */}
    <details className="doc-side-pop" onClick={e => { if ((e.target as HTMLElement).closest('a')) (e.currentTarget as HTMLDetailsElement).open = false }}>
      <summary><BookOpen size={14} aria-hidden="true" /><span>{nav.title}{current && <em> / {current.title}</em>}</span><ChevronDown size={14} aria-hidden="true" /></summary>
      <div className="doc-side-pop-body doc-side">{list}</div>
    </details>
  </>
}

/**
 * The docs list opening and closing. The page is laid out once, as it will be, and what moved glides there from where
 * it was: the doc and the button. Easing the column's width instead would lay a long doc out again on every frame, and
 * its text would jump when "On this page" finds room halfway. Call what this returns just before the change.
 */
function useGlide(side: React.RefObject<HTMLElement | null>, open: boolean) {
  const from = useRef<{ lefts: Map<Element, number>; aside: boolean } | null>(null)
  const running = useRef<Animation[]>([])
  const parts = () => {
    const doc = side.current?.parentElement?.querySelector('.doc-scroll .doc-enter')
    const host = doc && [doc, ...doc.querySelectorAll('*')].find(e => e.shadowRoot?.querySelector('.reader-main'))
    const within = host?.shadowRoot ?? doc
    const aside = within?.querySelector<HTMLElement>('.reader-aside')
    return { moving: [side.current?.querySelector('.doc-side-toggle'), within?.querySelector('.reader-main') ?? doc].filter(e => !!e), aside }
  }
  useLayoutEffect(() => {
    const was = from.current
    from.current = null
    if (!was || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const { moving, aside } = parts()
    const time = { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    running.current = moving.flatMap(e => {
      const by = (was.lefts.get(e) ?? NaN) - e.getBoundingClientRect().left
      return by ? [e.animate([{ transform: `translateX(${by}px)` }, { transform: 'none' }], time)] : []
    })
    if (aside?.offsetWidth && !was.aside) running.current.push(aside.animate([{ opacity: 0 }, { opacity: 1 }], time))
  }, [open])
  return () => {
    const { moving, aside } = parts()
    // Pressed again halfway: it turns back from where it is.
    from.current = { lefts: new Map(moving.map(e => [e, e.getBoundingClientRect().left])), aside: !!aside?.offsetWidth }
    running.current.forEach(a => a.cancel())
  }
}

const draftKey = (id: string) => `devflow-draft-${id}`

/** Text on the left, the doc on the right. Saving checks the format, the same check agents get. */
function Editor({ doc, crumbs }: { doc: Doc; crumbs: { label: string; href: string }[] }) {
  const saved = useRef(doc.body)
  const [body, setBody] = useState(() => localStorage.getItem(draftKey(doc.id)) ?? doc.body)
  const [shown, setShown] = useState(body)
  const [busy, run] = useBusy()
  const area = useRef<HTMLTextAreaElement>(null)
  const dirty = body !== saved.current
  // Drawn a moment after typing stops; an unsaved draft survives closing the tab.
  useEffect(() => {
    const t = setTimeout(() => { setShown(body); if (dirty) localStorage.setItem(draftKey(doc.id), body); else localStorage.removeItem(draftKey(doc.id)) }, 250)
    return () => clearTimeout(t)
  }, [body, dirty])
  const problems = useMemo(() => docProblems({ format: doc.format, template: doc.template, body: shown }), [doc.format, doc.template, shown])
  const changedElsewhere = doc.body !== saved.current
  const leave = () => { localStorage.removeItem(draftKey(doc.id)); setParam('edit', null) }
  const save = () => run(async () => { if (!dirty || await act('doc.update', { id: doc.id, body }, { quiet: true })) leave() })
  return (
    <Page title={doc.title} crumbs={crumbs} meta={dirty ? 'Not saved yet' : undefined} actions={<>
      <Button variant="ghost" onClick={leave}>{dirty ? 'Discard' : 'Close'}</Button>
      <Button variant="primary" loading={busy} disabled={problems.length > 0} onClick={save}>Save</Button></>}>
      {changedElsewhere && <p className="notice amber"><TriangleAlert size={15} /><span>This doc was changed while you were editing. Saving replaces that version. <button type="button" className="link-btn" onClick={() => { saved.current = doc.body; setBody(doc.body) }}>Load it instead</button></span></p>}
      {problems.length > 0 && <div className="notice amber" role="status"><TriangleAlert size={15} /><div><strong>Fix this before saving</strong><ul className="problems">{problems.slice(0, 6).map(p => <li key={p}>{p}</li>)}</ul></div></div>}
      <div className="doc-editor">
        <textarea ref={area} className="textarea code-edit" aria-label={doc.format === 'page' ? `${doc.title}, HTML` : `${doc.title}, ${TEMPLATES[doc.template].label}`} spellCheck={doc.format !== 'page'} value={body} onChange={e => setBody(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!problems.length) save() } }} />
        <div className="doc-preview">{doc.format === 'page' ? <PageFrame html={shown} title={doc.title} /> : <DocView doc={{ ...doc, body: shown }} />}</div>
      </div>
    </Page>
  )
}

const VERSIONS = [0, 1, 2, 3].map(i => ({ sha: `${i}`, date: new Date(Date.now() - i * 864e5).toISOString() }))
/** Earlier versions, read from the backup repo's commits. */
function Versions({ doc: opened, onClose }: { doc: Doc; onClose: () => void }) {
  const doc = useRecord('doc', opened.id) ?? opened  // it can change while this is open
  const [list, setList] = useState<{ sha: string; date: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ sha: string; body: string } | null>(null)
  const [busy, run] = useBusy()
  const source = async () => { const c = await db.backup.get('backup'); if (!c) throw new Error('There is no backup yet.'); return { gh: await github(), ref: { owner: c.owner, repo: c.repo }, branch: c.branch } }
  // On the workspace's own branch: a repo can hold several workspaces' backups.
  useEffect(() => { source().then(({ gh, ref, branch }) => gh.history(ref, pathFor('doc', doc), branch)).then(setList, e => setError((e as Error).message)) }, [doc.id])
  const open = (sha: string) => run(async () => {
    const { gh, ref } = await source()
    const text = await gh.getFile(ref, pathFor('doc', doc), sha)
    if (text === null) throw new Error('That version can’t be read.')
    setPicked({ sha, body: String(deserializeRecord(text, doc.format).body ?? '') })
  })
  return (
    <WindowForm size="xl" title={`Earlier versions of “${doc.title}”`} description="One for every backup in which this doc changed."
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" disabled={!picked || picked.body === doc.body} loading={busy} onClick={() => run(async () => { if (await act('doc.update', { id: doc.id, body: picked!.body })) onClose() })}>Bring this version back</Button></>}>
      {error ? <p className="notice red">{error}</p> : <Ghost on={!list}>{list && !list.length ? <p className="muted">Nothing yet. The first version is kept with the next backup.</p> : (
        <div className="versions">
          <ol>{(list ?? VERSIONS).map((v, i) => <li key={v.sha}><button type="button" aria-pressed={picked?.sha === v.sha} onClick={() => open(v.sha)}>{i === 0 ? 'Latest backup' : ago(v.date)}<span className="faint">{new Date(v.date).toLocaleString()}</span></button></li>)}</ol>
          <div className="doc-preview">{picked ? doc.format === 'page' ? <PageFrame key={picked.sha} html={picked.body} title={doc.title} /> : <DocView key={picked.sha} doc={{ ...doc, body: picked.body }} /> : <p className="muted">Pick a version to read it.</p>}</div>
        </div>
      )}</Ghost>}
    </WindowForm>
  )
}
