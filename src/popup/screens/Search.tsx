import React, { useState } from 'react'
import { ArrowLeft, Bug, FileText, FolderKanban, Search as SearchIcon } from 'lucide-react'
import { useRecords } from '../../app/hooks'
import { IconButton, SearchField, TaskCheck } from '../../ui'
import { act } from '../../app/hooks'
import { Empty, Group } from '../parts'
import { back, open } from '../nav'

/** Find anything in the workspace: tasks, projects, bugs and notes, as you type. */
export function SearchScreen() {
  const [q, setQ] = useState('')
  const tasks = useRecords('task')
  const projects = useRecords('project')
  const bugs = useRecords('bug')
  const notes = useRecords('note')
  const term = q.trim().toLowerCase()
  const hit = (...fields: (string | undefined | null)[]) => fields.some(f => f?.toLowerCase().includes(term))

  const t = term ? (tasks ?? []).filter(x => hit(x.title, x.description, ...x.links))
    .sort((a, b) => Number(a.status === 'Done') - Number(b.status === 'Done') || b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8) : []
  const p = term ? (projects ?? []).filter(x => hit(x.name, x.description, x.repoFullName)).slice(0, 5) : []
  const b = term ? (bugs ?? []).filter(x => hit(x.title, x.description)).slice(0, 5) : []
  const n = term ? (notes ?? []).filter(x => hit(x.title, x.content, ...x.tags)).slice(0, 5) : []
  const none = term && !t.length && !p.length && !b.length && !n.length

  return (
    <div className="p-screen">
      <div className="p-screen-head">
        <IconButton small label="Back" onClick={back}><ArrowLeft size={15} /></IconButton>
        <SearchField size="s" wrapperClassName="p-grow" autoFocus value={q} onChange={setQ} placeholder="Search tasks, projects, bugs, notes" aria-label="Search everything" />
      </div>
      <div className="p-detail">
        {p.length > 0 && (
          <Group title="Projects">
            <div className="rows">{p.map(x => (
              <div key={x.id} className="row p-row">
                <button className="row-open" aria-label={`Open project ${x.name}`} onClick={() => open({ kind: 'project', id: x.id })} />
                <FolderKanban size={14} className="faint" />
                <div className="row-main"><span className="row-title">{x.name}</span></div>
                <div className="row-meta">{x.status}</div>
              </div>
            ))}</div>
          </Group>
        )}
        {t.length > 0 && (
          <Group title="Tasks">
            <div className="rows">{t.map(x => (
              <div key={x.id} className="row p-row">
                <button className="row-open" aria-label={`Open task ${x.title}`} onClick={() => open({ kind: 'task', id: x.id })} />
                <TaskCheck status={x.status} title={x.title} onToggle={() => act('task.update', { id: x.id, status: x.status === 'Done' ? 'Todo' : 'Done' })} />
                <div className="row-main"><span className={`row-title ${x.status === 'Done' ? 'done' : ''}`}>{x.title}</span></div>
                <div className="row-meta">{projects?.find(pr => pr.id === x.projectId)?.name}</div>
              </div>
            ))}</div>
          </Group>
        )}
        {b.length > 0 && (
          <Group title="Bugs">
            <div className="rows">{b.map(x => (
              <div key={x.id} className="row p-row">
                <button className="row-open" aria-label={`Open bug ${x.title}`} onClick={() => open({ kind: 'bug', id: x.id })} />
                <Bug size={14} className="faint" />
                <div className="row-main"><span className="row-title">{x.title}</span></div>
                <div className="row-meta">{x.status}</div>
              </div>
            ))}</div>
          </Group>
        )}
        {n.length > 0 && (
          <Group title="Notes">
            <div className="rows">{n.map(x => (
              <div key={x.id} className="row p-row">
                <button className="row-open" aria-label={`Open note ${x.title}`} onClick={() => open({ kind: 'note', id: x.id })} />
                <FileText size={14} className="faint" />
                <div className="row-main"><span className="row-title">{x.title}</span></div>
              </div>
            ))}</div>
          </Group>
        )}
        {!term && <Empty icon={<SearchIcon size={16} />} title="Search your workspace">Titles, descriptions, notes and linked issues like owner/repo#12.</Empty>}
        {none && <Empty icon={<SearchIcon size={16} />} title="Nothing found">No task, project, bug or note mentions “{q.trim()}”.</Empty>}
      </div>
    </div>
  )
}
