import React, { useState } from 'react'
import { StickyNote } from 'lucide-react'
import type { Note, Project } from '../../core/model/schemas'
import { useRecords, useTasks } from '../../app/hooks'
import { EmptyState, SearchField, Segmented, Skeleton } from '../../ui'
import { Section } from '../../app/Shell'
import { NoteComposer, NoteItem } from './NoteItem'

/** A project's notes: its own, and what was written on its tasks. Pinned first. */
export function ProjectNotes({ project }: { project: Project }) {
  const notes = useRecords('note', n => n.projectId === project.id, [project.id])
  const tasks = useTasks()
  const [show, setShow] = useState<'project' | 'decision' | 'all'>('project')
  const [search, setSearch] = useState('')
  if (!notes || !tasks) return <Skeleton />
  const words = search.trim().toLowerCase()
  const shown = notes
    .filter(n => (show === 'all' || (show === 'decision' ? n.kind === 'decision' : !n.taskId)) && (!words || `${n.title} ${n.body}`.toLowerCase().includes(words)))
    .sort((a, b) => b.id.localeCompare(a.id))
  const pinned = shown.filter(n => n.pinned), rest = shown.filter(n => !n.pinned)
  const list = (l: Note[]) => <div className="note-list">{l.map(n => <NoteItem key={n.id} note={n} project={project} task={n.taskId ? tasks.byId.get(n.taskId) : null} />)}</div>
  return (
    <div className="stack readable">
      <div className="toolbar">
        <SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find a note…" aria-label="Find a note" />
        <Segmented size="s" label="Show" value={show} onChange={setShow} options={[{ value: 'project', label: 'Project' }, { value: 'decision', label: 'Decisions' }, { value: 'all', label: 'With task notes' }]} />
      </div>
      <NoteComposer projectId={project.id} />
      {pinned.length > 0 && <Section title="Pinned">{list(pinned)}</Section>}
      {rest.length > 0 && (pinned.length ? <Section title="Others">{list(rest)}</Section> : list(rest))}
      {!shown.length && <EmptyState icon={<StickyNote size={18} />} title={words ? 'No note matches' : show === 'decision' ? 'No decisions written down' : 'No notes yet'}>
        {words ? 'Try other words, or show task notes too.' : 'Keep what you learn and decide here. Agents read pinned notes before they start on a task.'}</EmptyState>}
    </div>
  )
}
