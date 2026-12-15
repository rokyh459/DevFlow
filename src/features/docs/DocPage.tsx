import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Download, GitPullRequest, History, MoreHorizontal, Pencil, Printer, RotateCcw, Trash2, TriangleAlert } from 'lucide-react'
import { base64ToBytes, github } from '../../core/github/client'
import { exportHtmlDoc, docCss } from '../../core/docs/load'
import { standalone } from '../../core/docs/render'
import { docProblems } from '../../core/docs/validate'
import { TEMPLATES } from '../../core/docs/templates'
import { deserializeRecord, pathFor } from '../../core/sync/files'
import type { Doc, Project } from '../../core/model/schemas'
import { db } from '../../database/db'
import { Page } from '../../app/Shell'
import { ago, download } from '../../app/format'
import { act, projectHref, repoAct, useBusy, useRecord } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { Button, EmptyState, IconButton, Menu, Modal, Skeleton } from '../../ui'
import { DocView, FileView, markdownDocHtml } from './DocView'

const BLOCK_SNIPPETS: Record<string, string> = {
  Section: '<df-section title="">\n  <p></p>\n</df-section>',
  Callout: '<df-callout kind="info" title="">\n  <p></p>\n</df-callout>',
  Numbers: '<df-stats>\n  <df-stat value="" label=""></df-stat>\n  <df-stat value="" label=""></df-stat>\n</df-stats>',
  Timeline: '<df-timeline>\n  <df-event title="" date="" state="done"></df-event>\n  <df-event title="" date="" state="active"></df-event>\n</df-timeline>',
  Steps: '<df-steps>\n  <df-step title=""><p></p></df-step>\n  <df-step title=""><p></p></df-step>\n</df-steps>',
  Comparison: '<df-compare>\n  <df-option title="" verdict="chosen"><p></p></df-option>\n  <df-option title="" verdict="rejected"><p></p></df-option>\n</df-compare>',
  Checklist: '<df-checklist>\n  <df-item done></df-item>\n  <df-item></df-item>\n</df-checklist>',
  Table: '<table>\n  <thead><tr><th></th><th></th></tr></thead>\n  <tbody><tr><td></td><td></td></tr></tbody>\n</table>',
  Diagram: '<df-diagram title="">\nflowchart LR\n  A[Start] --> B[End]\n</df-diagram>',
  Code: '<df-code lang="">\n\n</df-code>',
  'Live roadmap': '<df-roadmap></df-roadmap>',
  'Live tasks': '<df-tasks show="open"></df-tasks>',
}

export function DocPage({ project, id }: { project: Project; id: string }) {
  const doc = useRecord('doc', id)
  const editing = useRoute().params.get('edit') === '1'
  const [history, setHistory] = useState(false)
  const crumbs = [{ label: project.name, href: href(projectHref(project)) }, { label: 'Docs', href: href(projectHref(project, 'docs')) }]
  if (doc === undefined) return null
  if (!doc || doc.deletedAt) return <Page title="Doc" crumbs={crumbs}><EmptyState icon={<Trash2 size={18} />} title={doc ? `“${doc.title}” is in Trash` : 'This doc doesn’t exist'} actions={doc && <Button icon={<RotateCcw size={14} />} onClick={() => act('doc.restore', { id })}>Restore it</Button>} /></Page>
  if (editing && doc.format !== 'file') return <Editor doc={doc} crumbs={crumbs} />

  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doc'
  const asHtml = async () => (doc.format === 'html' ? exportHtmlDoc(doc.id) : standalone(doc.title, markdownDocHtml(doc.title, doc.body), docCss))
  const saveFile = async () => {
    if (doc.format === 'file') { const row = await db.files.get(doc.id); if (row) download(doc.file!.name, base64ToBytes(row.data) as BlobPart, doc.file!.mime) }
    else download(`${slug}.html`, await asHtml(), 'text/html')
  }
  const print = async () => {
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    frame.src = URL.createObjectURL(new Blob([await asHtml()], { type: 'text/html' }))
    frame.onload = () => { frame.contentWindow!.addEventListener('afterprint', () => { URL.revokeObjectURL(frame.src); frame.remove() }); frame.contentWindow!.print() }
    document.body.append(frame)
  }
  const pick = (v: string) => {
    if (v === 'download') saveFile()
    else if (v === 'md') download(`${slug}.md`, `# ${doc.title}\n\n${doc.body}`, 'text/markdown')
    else if (v === 'print') print()
    else if (v === 'history') setHistory(true)
    else if (v === 'rename') openForm({ title: 'Rename doc', submitLabel: 'Rename', fields: [{ key: 'title', label: 'Title', required: true, initial: doc.title }], onSubmit: async ({ title }) => { await act('doc.update', { id, title }, { quiet: true }) } })
    else if (v === 'publish') openForm({
      title: 'Publish to the repo', description: `Opens a pull request in ${project.repo} that adds this doc as a file.`, submitLabel: 'Open pull request',
      fields: [{ key: 'path', label: 'File', required: true, initial: `docs/${doc.format === 'file' ? doc.file!.name : `${slug}.${doc.format}`}` }],
      onSubmit: async ({ path }) => { await repoAct('doc.publish', { projectId: project.id, docId: id, path }) },
    })
    else if (v === 'trash') act('doc.delete', { id }).then(ok => { if (ok) navigate(projectHref(project, 'docs')) })
  }
  return (
    <Page title={doc.title} crumbs={crumbs} meta={`${doc.updatedBy ?? 'You'} · ${ago(doc.updatedAt)}`} actions={<>
      {doc.format !== 'file' && <Button icon={<Pencil size={13} />} onClick={() => setParam('edit', '1')}>Edit</Button>}
      <Menu label="Doc actions" placement="bottom-end" onPick={pick} items={[
        { value: 'rename', label: 'Rename', icon: <Pencil size={14} /> },
        { value: 'download', label: doc.format === 'file' ? 'Download' : 'Download as HTML', icon: <Download size={14} /> },
        ...(doc.format === 'md' ? [{ value: 'md', label: 'Download as Markdown', icon: <Download size={14} /> }] : []),
        ...(doc.format !== 'file' ? [{ value: 'print', label: 'Print or save as PDF', icon: <Printer size={14} /> }, { value: 'history', label: 'Earlier versions', icon: <History size={14} /> }] : []),
        ...(project.repo ? [{ value: 'publish', label: 'Publish to the repo…', icon: <GitPullRequest size={14} /> }] : []),
        'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
      ]} trigger={p => <IconButton small label="Doc actions" {...p}><MoreHorizontal size={16} /></IconButton>} /></>}>
      {doc.format === 'file' ? <FileView doc={doc} onDownload={saveFile} /> : <DocView doc={doc} />}
      {history && <Versions doc={doc} onClose={() => setHistory(false)} />}
    </Page>
  )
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
  const insert = (text: string) => {
    const el = area.current!
    const at = el.selectionEnd
    const next = `${body.slice(0, at)}${at && body[at - 1] !== '\n' ? '\n' : ''}${text}\n${body.slice(at)}`
    setBody(next)
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = at + text.length + 1 })
  }
  return (
    <Page title={doc.title} crumbs={crumbs} meta={dirty ? 'Not saved yet' : undefined} actions={<>
      {doc.format === 'html' && <Menu label="Insert a block" placement="bottom-end" onPick={(k: string) => insert(BLOCK_SNIPPETS[k])} items={Object.keys(BLOCK_SNIPPETS).map(k => ({ value: k, label: k }))} trigger={p => <Button {...p}>Insert</Button>} />}
      <Button variant="ghost" onClick={leave}>{dirty ? 'Discard' : 'Close'}</Button>
      <Button variant="primary" loading={busy} disabled={problems.length > 0} onClick={save}>Save</Button></>}>
      {changedElsewhere && <p className="notice amber"><TriangleAlert size={15} /><span>This doc was changed while you were editing. Saving replaces that version. <button type="button" className="link-btn" onClick={() => { saved.current = doc.body; setBody(doc.body) }}>Load it instead</button></span></p>}
      {problems.length > 0 && <div className="notice amber" role="status"><TriangleAlert size={15} /><div><strong>Fix this before saving</strong><ul className="problems">{problems.slice(0, 6).map(p => <li key={p}>{p}</li>)}</ul></div></div>}
      <div className="doc-editor">
        <textarea ref={area} className="textarea code-edit" aria-label={`${doc.title}, ${TEMPLATES[doc.template].label}`} spellCheck value={body} onChange={e => setBody(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!problems.length) save() } }} />
        <div className="doc-preview"><DocView doc={{ ...doc, body: shown }} /></div>
      </div>
    </Page>
  )
}

/** Earlier versions, read from the backup repo's commits. */
function Versions({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [list, setList] = useState<{ sha: string; date: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ sha: string; body: string } | null>(null)
  const [busy, run] = useBusy()
  const source = async () => { const c = await db.backup.get('backup'); if (!c) throw new Error('There is no backup yet.'); return { gh: await github(), ref: { owner: c.owner, repo: c.repo } } }
  useEffect(() => { source().then(({ gh, ref }) => gh.history(ref, pathFor('doc', doc))).then(setList, e => setError((e as Error).message)) }, [doc.id])
  const open = (sha: string) => run(async () => {
    const { gh, ref } = await source()
    const text = await gh.getFile(ref, pathFor('doc', doc), sha)
    if (text === null) throw new Error('That version can’t be read.')
    setPicked({ sha, body: String(deserializeRecord(text, doc.format).body ?? '') })
  })
  return (
    <Modal open onClose={onClose} size="l" title="Earlier versions" description="One for every backup in which this doc changed."
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" disabled={!picked || picked.body === doc.body} loading={busy} onClick={() => run(async () => { if (await act('doc.update', { id: doc.id, body: picked!.body })) onClose() })}>Bring this version back</Button></>}>
      {error ? <p className="notice red">{error}</p> : !list ? <Skeleton /> : !list.length ? <p className="muted">Nothing yet. The first version is kept with the next backup.</p> : (
        <div className="versions">
          <ol>{list.map((v, i) => <li key={v.sha}><button type="button" aria-pressed={picked?.sha === v.sha} onClick={() => open(v.sha)}>{i === 0 ? 'Latest backup' : ago(v.date)}<span className="faint">{new Date(v.date).toLocaleString()}</span></button></li>)}</ol>
          <div className="doc-preview">{picked ? <DocView key={picked.sha} doc={{ ...doc, body: picked.body }} /> : <p className="muted">Pick a version to read it.</p>}</div>
        </div>
      )}
    </Modal>
  )
}
