import { isOn } from '@devflow/core/modules/flags'
import { useState } from 'react'
import { StickyNote } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import { act, useBusy } from '@devflow/kit/data/hooks'
import { projectOptions } from '@devflow/kit/forms/options'
import { Button, Field, Input, openWindow, Select, WindowForm } from '@devflow/ui'
import { NoteText } from '@devflow/kit/notes/NoteText'

/** A new note in a window, written in the same editor as everywhere: headings, lists, tables, pictures and files. */
export const openNewNote = (projects: Project[], at?: string) => openWindow(close => <NewNote projects={projects} at={at} close={close} />, { icon: <StickyNote size={16} /> })

function NewNote({ projects, at, close }: { projects: Project[]; at?: string; close: () => void }) {
  const [title, setTitle] = useState(''), [body, setBody] = useState('')
  const [projectId, setProjectId] = useState<string | null>(projects.find(p => p.id === at)?.id ?? (projects.length === 1 ? projects[0].id : null))
  const [busy, run] = useBusy()
  const ready = !!(title.trim() || body.trim())
  return (
    <WindowForm title="New note" name={title} size="l"
      onSubmit={e => { e.preventDefault(); if (ready && !busy) void run(async () => { if (await act('note.create', { title: title.trim(), body: body.trim(), projectId })) close() }) }}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={!ready} loading={busy}>Add note</Button></>}>
      <div className="form-grid">
        <Field label="Title" className="half"><Input autoFocus value={title} onChange={e => setTitle(e.target.value)} /></Field>
        {isOn('projects') && <Field label="Project" className="half"><Select label="Project" value={projectId} allowEmpty="Unsorted" options={projectOptions(projects)} onChange={setProjectId} /></Field>}
        <div className="new-note-text"><span className="field-label" aria-hidden="true">Note</span>
          <NoteText className="textarea" place={{ projectId, folderId: null }} value={body} onChange={setBody} placeholder="Write, or type “/”" /></div>
      </div>
    </WindowForm>
  )
}
