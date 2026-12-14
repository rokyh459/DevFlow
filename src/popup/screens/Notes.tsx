import React, { useEffect, useRef, useState } from 'react'
import { FileText, ExternalLink, Trash2, Plus, Check } from 'lucide-react'
import type { Note } from '../../core/model/schemas'
import { act, useRecord, useRecords } from '../../app/hooks'
import { ago } from '../../app/format'
import { Button, IconButton, SearchField, Select, Skeleton, TextArea } from '../../ui'
import { Empty, Group, ScreenHead } from '../parts'
import { back, open, openInApp } from '../nav'

/** First non-heading line of a note, for the list. */
const excerpt = (md: string) => md.split('\n').filter(l => !/^\s*#/.test(l)).map(l => l.replace(/^[>*\-\s]+/, '').trim()).find(Boolean)?.slice(0, 90) ?? ''

/** Notes: search, read and write notes and docs without leaving the page you're on. */
export function NotesTab() {
  const notes = useRecords('note')
  const projects = useRecords('project')
  const [q, setQ] = useState('')
  if (!notes) return <Skeleton rows={4} />
  const term = q.trim().toLowerCase()
  const list = notes
    .filter(n => !term || n.title.toLowerCase().includes(term) || n.content.toLowerCase().includes(term) || n.tags.some(t => t.toLowerCase().includes(term)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const create = async () => {
    const n = await act<Note>('note.create', { title: term ? q.trim() : 'Untitled note', content: '' }, { quiet: true })
    if (n) open({ kind: 'note', id: n.id })
  }

  return (
    <div className="p-stack">
      <div className="p-toolbar">
        <SearchField size="s" wrapperClassName="p-grow" value={q} onChange={setQ} placeholder="Search notes" aria-label="Search notes" />
        <Button small variant="primary" icon={<Plus size={12} />} onClick={create}>{term ? 'Create' : 'New'}</Button>
      </div>
      {list.length > 0 && (
        <Group title={term ? 'Matches' : 'Recent'} count={list.length}>
          <div className="rows">
            {list.slice(0, 40).map(n => {
              const project = projects?.find(p => p.id === n.projectId)
              return (
                <div key={n.id} className="row p-row p-note-row">
                  <button className="row-open" aria-label={`Open note ${n.title}`} onClick={() => open({ kind: 'note', id: n.id })} />
                  <FileText size={14} className="faint" />
                  <div className="row-main p-row-main">
                    <span className="row-title">{n.title}</span>
                    <span className="p-row-sub">
                      {project && <span>{project.name}</span>}
                      <span>{excerpt(n.content) || <span className="faint">Empty</span>}</span>
                    </span>
                  </div>
                  <div className="row-meta"><span>{ago(n.updatedAt)}</span></div>
                </div>
              )
            })}
          </div>
        </Group>
      )}
      {!list.length && (
        <Empty icon={<FileText size={16} />} title={term ? 'No notes match' : 'No notes yet'}>
          {term ? <>Press Create to start a note called “{q.trim()}”.</> : 'Jot down decisions, commands and links. Notes back up to your GitHub repo as Markdown.'}
        </Empty>
      )}
    </div>
  )
}

/** Write a note in place. Saves as you type (after a short pause) and when you leave. */
export function NoteScreen({ id }: { id: string }) {
  const note = useRecord('note', id)
  const projects = useRecords('project')
  const [title, setTitle] = useState<string | null>(null)
  const [content, setContent] = useState<string | null>(null)
  const [saved, setSaved] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef({ title, content })
  latest.current = { title, content }

  useEffect(() => {
    if (note && title === null) { setTitle(note.title); setContent(note.content) }
  }, [note]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    clearTimeout(timer.current)
    const { title: t, content: c } = latest.current
    if (!note || t === null || c === null) return
    const patch: Partial<Note> = {}
    if (t.trim() && t.trim() !== note.title) patch.title = t.trim()
    if (c !== note.content) patch.content = c
    if (Object.keys(patch).length) await act('note.update', { id, ...patch }, { quiet: true })
    setSaved(true)
  }
  const schedule = () => { setSaved(false); clearTimeout(timer.current); timer.current = setTimeout(save, 700) }
  // Save on the way out: going back, switching tabs, or the popup closing.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') save() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', save)
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); save() }
  }, [note?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (note === undefined) return <Skeleton rows={6} />
  if (note === null || note.deletedAt) return <div className="p-screen"><ScreenHead title="Note" /><Empty icon={<Trash2 size={16} />} title="This note is gone">It was moved to Trash.</Empty></div>

  return (
    <div className="p-screen">
      <ScreenHead title={<span className="p-saved-state">{saved ? <><Check size={11} /> Saved</> : 'Saving…'}</span>}
        actions={<>
          <IconButton small label="Open in DevFlow" onClick={() => { save(); openInApp(`notes/${id}`) }}><ExternalLink size={14} /></IconButton>
          <IconButton small label="Move to Trash" onClick={() => { act('note.delete', { id }); back() }}><Trash2 size={14} /></IconButton>
        </>} />
      <div className="p-detail p-note">
        <input className="input bare p-title-input" value={title ?? ''} placeholder="Title" aria-label="Note title"
          onChange={e => { setTitle(e.target.value); schedule() }} />
        <Select size="s" className="ghost" label="Project" value={note.projectId} allowEmpty="No project"
          options={(projects ?? []).map(p => ({ value: p.id, label: p.name }))} onChange={v => act('note.update', { id, projectId: v }, { quiet: true })} />
        <TextArea className="p-note-body" autosize maxRows={40} rows={12} value={content ?? ''} placeholder="Write in Markdown…" aria-label="Note"
          onChange={e => { setContent(e.target.value); schedule() }} />
      </div>
    </div>
  )
}
