import React, { useState } from 'react'
import { BookText, FileCode2, FileText, Paperclip, Plus, Upload } from 'lucide-react'
import { bytesToBase64 } from '../../core/github/client'
import { starter, TEMPLATES, type Template } from '../../core/docs/templates'
import { MAX_FILE_BYTES } from '../../core/actions/entities'
import { DOC_TEMPLATE, type Doc, type Project } from '../../core/model/schemas'
import { act, projectHref, useBusy, useRecords } from '../../app/hooks'
import { ago, fileSize } from '../../app/format'
import { href, navigate } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, EmptyState, Field, Input, Modal, RadioGroup, Skeleton } from '../../ui'

export const FORMAT_ICON = { html: BookText, md: FileText, file: Paperclip }

export async function attachFiles(projectId: string, files: File[]) {
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) { useUi.getState().toast({ text: `${f.name} is ${fileSize(f.size)}. Files can be up to 5 MB.`, tone: 'error' }); continue }
    await act('doc.attach', { projectId, name: f.name, mime: f.type || 'application/octet-stream', data: bytesToBase64(new Uint8Array(await f.arrayBuffer())) })
  }
}

export function ProjectDocs({ project }: { project: Project }) {
  const docs = useRecords('doc', d => d.projectId === project.id, [project.id])?.sort((a, b) => a.order - b.order)
  const [creating, setCreating] = useState(false)
  const [over, setOver] = useState(false)
  const written = docs?.filter(d => d.format !== 'file') ?? [], files = docs?.filter(d => d.format === 'file') ?? []
  return (
    <div className="stack readable drop-zone" data-over={over || undefined}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); attachFiles(project.id, [...e.dataTransfer.files]) }}>
      <div className="toolbar">
        <Button small variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New doc</Button>
        <label className="btn small file-btn"><Upload size={14} />Attach files
          <input type="file" multiple className="visually-hidden" onChange={e => { attachFiles(project.id, [...(e.target.files ?? [])]); e.target.value = '' }} /></label>
      </div>
      {!docs ? <Skeleton /> : !docs.length ? (
        <EmptyState icon={<BookText size={18} />} title="No docs yet">Plans, specs and decisions, all in one format. Write one from a template, drop a file here, or ask your agent for one.</EmptyState>
      ) : (
        <>
          {written.length > 0 && <div className="rows">{written.map(d => <DocRow key={d.id} doc={d} />)}</div>}
          {files.length > 0 && <section className="section"><div className="section-head"><h2>Files <span className="count">{files.length}</span></h2></div><div className="rows">{files.map(d => <DocRow key={d.id} doc={d} />)}</div></section>}
        </>
      )}
      {creating && <NewDoc project={project} onClose={() => setCreating(false)} />}
    </div>
  )
}

function DocRow({ doc }: { doc: Doc }) {
  const Icon = FORMAT_ICON[doc.format]
  return (
    <div className="row doc-row">
      <a className="row-open" href={href(projectHref(doc.projectId, `docs/${doc.id}`))} aria-label={`Open ${doc.title}`} />
      <Icon size={16} className="faint" />
      <div className="row-main"><span className="row-title">{doc.title}</span></div>
      <div className="row-meta">
        {doc.file ? <span>{fileSize(doc.file.size)}</span> : doc.template !== 'blank' && <span>{TEMPLATES[doc.template].label}</span>}
        <span className="hide-narrow">{doc.updatedBy ?? 'You'} · {ago(doc.updatedAt)}</span>
      </div>
    </div>
  )
}

function NewDoc({ project, onClose }: { project: Project; onClose: () => void }) {
  const [template, setTemplate] = useState<Template>('plan')
  const [format, setFormat] = useState<'html' | 'md'>('html')
  const [title, setTitle] = useState('')
  const [busy, run] = useBusy()
  const name = title.trim() || (template === 'blank' ? 'Untitled' : `${project.name}: ${TEMPLATES[template].label.toLowerCase()}`)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const doc = await act<Doc>('doc.create', { projectId: project.id, title: name, template, format, body: starter(template, format, name) }, { quiet: true })
      if (doc) navigate(projectHref(project, `docs/${doc.id}`), { edit: '1' })
    })
  }
  return (
    <Modal open onClose={onClose} size="l" title="New doc" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create doc</Button></>}>
      <div className="form-grid">
        <RadioGroup legend="Template" variant="cards" columns={3} value={template} onChange={setTemplate} options={DOC_TEMPLATE.map(t => ({ value: t, label: TEMPLATES[t].label, description: TEMPLATES[t].use }))} />
        <Field label="Title"><Input value={title} placeholder={name} onChange={e => setTitle(e.target.value)} /></Field>
        <RadioGroup legend="Format" variant="cards" columns={2} value={format} onChange={setFormat} options={[
          { value: 'html', label: 'Designed', description: 'Callouts, timelines, diagrams and the live roadmap', icon: <BookText size={15} /> },
          { value: 'md', label: 'Markdown', description: 'Plain text, quick to write', icon: <FileCode2 size={15} /> },
        ]} />
      </div>
    </Modal>
  )
}
