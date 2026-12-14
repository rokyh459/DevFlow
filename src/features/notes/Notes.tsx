import React, { useState } from 'react'
import { Markdown } from '../../ui/Markdown'
import { FileText, Plus, Trash2, Code2, Copy, BookOpen } from 'lucide-react'
import type { Note, Snippet } from '../../core/model/schemas'
import { Page, ago } from '../../app/Shell'
import { act, useRecord, useRecords } from '../../app/hooks'
import { href, navigate, useRoute } from '../../app/router'
import { AiBadge, Button, EmptyState, IconButton, Pill, SearchField, Segmented, Select, Skeleton } from '../../ui'
import { EditableText } from '../tasks/TaskDetail'
import { useUi } from '../../app/state'

async function createNote(kind: Note['kind'], projectId?: string) {
  const note = await act<Note>('note.create', { title: kind === 'doc' ? 'Untitled doc' : 'Untitled note', kind, projectId: projectId ?? null, content: '' }, { quiet: true })
  if (note) navigate(`notes/${note.id}`)
}

export function NoteList({ projectId, kind }: { projectId?: string; kind?: Note['kind'] }) {
  const [search, setSearch] = useState('')
  const notes = useRecords('note', n => (!projectId || n.projectId === projectId) && (!kind || n.kind === kind), [projectId, kind])
  const projects = useRecords('project')
  if (!notes) return <Skeleton />
  const term = search.toLowerCase()
  const shown = notes.filter(n => !term || `${n.title} ${n.content} ${n.tags.join(' ')}`.toLowerCase().includes(term))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <section className="section">
      <div className="section-head">
        <SearchField wrapperClassName="section-search" value={search} onChange={setSearch} placeholder="Search notes…" aria-label="Search notes" />
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => createNote(kind ?? 'note', projectId)}>{kind === 'doc' ? 'New doc' : 'New note'}</Button>
      </div>
      <div className="rows">
        {shown.map(n => (
          <div key={n.id} className="row">
            <a className="row-open" href={href(`notes/${n.id}`)} aria-label={`Open ${n.title}`} />
            {n.kind === 'doc' ? <BookOpen size={14} className="faint" /> : <FileText size={14} className="faint" />}
            <div className="row-main" style={{ display: 'grid', gap: 0 }}>
              <span className="row-title">{n.title}</span>
              <span className="muted row-title" style={{ font: 'var(--t-meta)' }}>{n.content.replace(/\[[ xX]\]|[#*`>_~\-\n]+|^\d+\.\s/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Empty'}</span>
            </div>
            <div className="row-meta">
              {n.via === 'agent' && <AiBadge />}
              {n.tags.slice(0, 2).map(t => <Pill key={t} outline>{t}</Pill>)}
              {!projectId && n.projectId && <span className="hide-narrow">{projects?.find(p => p.id === n.projectId)?.name}</span>}
              <span>{ago(n.updatedAt)}</span>
            </div>
          </div>
        ))}
      </div>
      {!shown.length && (
        <EmptyState icon={kind === 'doc' ? <BookOpen size={18} /> : <FileText size={18} />} title={search ? 'No notes match' : kind === 'doc' ? 'No docs for this project' : 'No notes yet'}>
          {search ? 'Try a different word.' : 'Notes are Markdown files in your data repo, so agents and teammates can read and edit them too.'}
        </EmptyState>
      )}
    </section>
  )
}

export function Notes() {
  const route = useRoute()
  const [kind, setKind] = useState<'all' | 'note' | 'doc'>('all')
  if (route.path[1]) return <NoteEditor id={route.path[1]} />
  return (
    <Page title="Notes & docs" views={<Segmented size="s" label="Show" value={kind} onChange={setKind} options={[{ value: 'all', label: 'All' }, { value: 'note', label: 'Notes' }, { value: 'doc', label: 'Docs' }]} />}>
      <NoteList kind={kind === 'all' ? undefined : kind} />
    </Page>
  )
}

function NoteEditor({ id }: { id: string }) {
  const note = useRecord('note', id)
  const projects = useRecords('project')
  const [mode, setMode] = useState<'write' | 'preview' | null>(null)
  if (note === undefined) return <Page title=" "><Skeleton /></Page>
  if (!note) return <Page title="Note not found" crumbs={[{ label: 'Notes', href: href('notes') }]}><p className="muted">It may have been deleted on another device.</p></Page>
  const update = (patch: Partial<Note>) => act('note.update', { id: note.id, ...patch }, { quiet: true })
  const project = projects?.find(p => p.id === note.projectId)
  return (
    <Page crumbs={project ? [{ label: project.name, href: href(`projects/${project.id}/docs`) }] : [{ label: 'Notes & docs', href: href('notes') }]}
      title={<EditableText key={note.id} fit className="detail-title page-title-edit" value={note.title} label="Title" onSave={title => title && update({ title })} />}
      subtitle={`Edited ${ago(note.updatedAt)}${note.updatedBy ? ` by @${note.updatedBy}` : ''} · saved automatically`}
      actions={<>
        <Select label="Kind" className="compact" value={note.kind} options={[{ value: 'note', label: 'Note' }, { value: 'doc', label: 'Doc' }]} onChange={v => v && update({ kind: v })} />
        <Select label="Project" className="compact" value={note.projectId} allowEmpty="No project" options={(projects ?? []).map(p => ({ value: p.id, label: p.name }))} onChange={v => update({ projectId: v })} />
        <IconButton label="Move note to Trash" onClick={async () => { if (await act('note.delete', { id: note.id })) navigate('notes') }}><Trash2 size={15} /></IconButton>
      </>}>
      {(() => {
        // Opens in preview when there's something to read, in write mode when empty.
        const shown = mode ?? (note.content.trim() ? 'preview' : 'write')
        return (
          <>
            <div className="note-toolbar">
              <TagEditor tags={note.tags} onChange={tags => update({ tags })} />
              <Segmented<'write' | 'preview'> label="Editor mode" value={shown} onChange={setMode}
                options={[{ value: 'write', label: 'Write' }, { value: 'preview', label: 'Preview' }]} />
            </div>
            {shown === 'write' ? (
              <EditableText key={`c${note.id}`} multiline className="textarea note-body" value={note.content} label="Note content"
                placeholder="Write in Markdown: # headings, **bold**, - lists, - [ ] checklists, `code`, [links](https://…)" onSave={content => update({ content })} />
            ) : (
              <Markdown source={note.content} className="note-body note-preview" onDoubleClick={() => setMode('write')} />
            )}
          </>
        )
      })()}
    </Page>
  )
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [value, setValue] = useState('')
  return (
    <div style={{ display: 'flex', gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}>
      {tags.map(t => <button key={t} type="button" className="pill outline" style={{ border: 0, cursor: 'pointer' }} title={`Remove tag ${t}`} onClick={() => onChange(tags.filter(x => x !== t))}>{t} ×</button>)}
      <form onSubmit={e => { e.preventDefault(); const t = value.trim().toLowerCase(); if (t && !tags.includes(t)) onChange([...tags, t]); setValue('') }}>
        <input className="input bare" value={value} onChange={e => setValue(e.target.value)} placeholder="+ tag" aria-label="Add tag" style={{ width: '6rem', height: '1.5rem', font: 'var(--t-meta)' }} />
      </form>
    </div>
  )
}

const LANGUAGES = ['text', 'bash', 'css', 'go', 'html', 'java', 'javascript', 'json', 'kotlin', 'python', 'ruby', 'rust', 'sql', 'swift', 'typescript', 'yaml']

export function Snippets() {
  const route = useRoute()
  const snippets = useRecords('snippet')
  const [lang, setLang] = useState<string | null>(null)
  if (route.path[1]) return <SnippetEditor id={route.path[1]} />
  const create = async () => {
    const s = await act<Snippet>('snippet.create', { title: 'Untitled snippet', language: lang ?? 'typescript', content: '' }, { quiet: true })
    if (s) navigate(`snippets/${s.id}`)
  }
  const langs = [...new Set((snippets ?? []).map(s => s.language))].sort()
  const shown = (snippets ?? []).filter(s => !lang || s.language === lang).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <Page title="Snippets" subtitle="Reusable code you reach for: commands, configs, queries." actions={<>
      {langs.length > 1 && <Select label="Language" className="compact" value={lang} allowEmpty="All languages" options={langs} onChange={setLang} />}
      {!!snippets?.length && <Button variant="primary" icon={<Plus size={14} />} onClick={create}>New snippet</Button>}
    </>}>
      {!snippets ? <Skeleton /> : shown.length ? (
        <div className="snippet-grid">
          {shown.map(s => (
            <article key={s.id} className="card snippet-card">
              <a className="row-open" href={href(`snippets/${s.id}`)} aria-label={`Open ${s.title}`} />
              <header><strong>{s.title}</strong><span className="key snippet-lang">{s.language}</span></header>
              <pre><code>{s.content.split('\n').slice(0, 6).join('\n') || ' '}</code></pre>
              <IconButton small label={`Copy ${s.title}`} className="snippet-copy card-corner" onClick={() => copy(s.content)}><Copy size={13} /></IconButton>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState icon={<Code2 size={18} />} title="No snippets yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={create}>New snippet</Button>}>
          Save the command you always look up. Snippets sync as Markdown files with the code in the body.
        </EmptyState>
      )}
    </Page>
  )
}

const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied to clipboard' }))

function SnippetEditor({ id }: { id: string }) {
  const s = useRecord('snippet', id)
  if (s === undefined) return <Page title=" "><Skeleton /></Page>
  if (!s) return <Page title="Snippet not found" crumbs={[{ label: 'Snippets', href: href('snippets') }]}><p className="muted">It may have been deleted.</p></Page>
  const update = (patch: Partial<Snippet>) => act('snippet.update', { id: s.id, ...patch }, { quiet: true })
  return (
    <Page crumbs={[{ label: 'Snippets', href: href('snippets') }]}
      title={<EditableText key={s.id} fit className="detail-title page-title-edit" value={s.title} label="Title" onSave={title => title && update({ title })} />}
      actions={<>
        <Select label="Language" className="compact" value={s.language} options={[...new Set([...LANGUAGES, s.language])]} onChange={v => v && update({ language: v })} />
        <Button icon={<Copy size={14} />} onClick={() => copy(s.content)}>Copy</Button>
        <IconButton label="Move snippet to Trash" onClick={async () => { if (await act('snippet.delete', { id: s.id })) navigate('snippets') }}><Trash2 size={15} /></IconButton>
      </>}>
      <EditableText key={`c${s.id}`} multiline className="textarea code-body" value={s.content} label="Code" placeholder="Paste or write code…" onSave={content => update({ content })} />
    </Page>
  )
}
