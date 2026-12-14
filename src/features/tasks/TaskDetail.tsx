import React, { useEffect, useRef, useState } from 'react'
import { X, Trash2, Play, Square, Sun, Link2, Plus, RotateCcw, CalendarDays, Flag, FolderKanban, CircleDot, Users, Milestone, GitPullRequest } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { PRIORITY, TASK_STATUS, type Task } from '../../core/model/schemas'
import { db } from '../../database/db'
import { AiBadge, Avatar, Button, DateField, IconButton, Menu, Pill, ScrollArea, Select } from '../../ui'
import { act, useKey, useMembers, useRecord, useRecords } from '../../app/hooks'
import { setParam } from '../../app/router'
import { listIssues, type IssueSummary } from '../../core/github/code'
import { ago, formatDuration, useAuth, useNow, useRunningTimer } from '../../app/Shell'
import { TaskRow, QuickAdd } from './TaskRow'
import { Comments } from '../comments/Comments'

/** Edits save as you go: selects on change, text on blur. Every change is an undoable action. */
export function TaskDetail({ id }: { id: string }) {
  const task = useRecord('task', id)
  const close = () => setParam('task', null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest('dialog, .menu')) close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <aside className="detail" aria-label="Task details">
      {task === undefined ? null : task === null ? (
        <div className="detail-inner">
          <div className="detail-top"><span className="key" /><IconButton label="Close" onClick={close}><X size={16} /></IconButton></div>
          <p className="muted">This task doesn’t exist in this workspace. It may have been deleted on another device.</p>
        </div>
      ) : <TaskBody task={task} close={close} />}
    </aside>
  )
}

function TaskBody({ task, close }: { task: Task; close: () => void }) {
  const key = useKey()
  const projects = useRecords('project')
  const milestones = useRecords('milestone', m => !task.projectId || m.projectId === task.projectId, [task.projectId])
  const subtasks = useRecords('task', t => t.parentId === task.id, [task.id])
  const parent = useRecord('task', task.parentId)
  const members = useMembers()
  const auth = useAuth()
  const running = useRunningTimer()
  const now = useNow()
  const entries = useRecords('timeEntry', e => e.taskId === task.id, [task.id])
  const tracked = (entries ?? []).reduce((sum, e) => sum + ((e.endAt ? Date.parse(e.endAt) : now) - Date.parse(e.startAt)), 0)
  const history = useLiveQuery(() => db.activity.where('workspaceId').equals(task.workspaceId)
    .filter(a => a.targets.some(t => t.id === task.id)).reverse().sortBy('at'), [task.id]) ?? []

  const update = (patch: Partial<Task>) => act('task.update', { id: task.id, ...patch }, { quiet: true })
  const timing = running?.taskId === task.id
  const people = [...new Set([...(members.map(m => m.login)), ...(auth?.login ? [auth.login] : []), ...task.assignees])]

  return (
    <div className="detail-inner">
      <div className="detail-top">
        <span className="key">{key(task.id)}{parent && <> · subtask of <button className="btn ghost small" onClick={() => setParam('task', parent.id)}>{parent.title}</button></>}</span>
        <IconButton label={timing ? 'Stop timer' : 'Start timer on this task'} onClick={() => act(timing ? 'timer.stop' : 'timer.start', timing ? {} : { taskId: task.id }, { quiet: true })}>
          {timing ? <Square size={14} /> : <Play size={14} />}
        </IconButton>
        <IconButton label="Move to Trash" onClick={async () => { if (await act('task.delete', { id: task.id })) close() }}><Trash2 size={15} /></IconButton>
        <IconButton label="Close details" onClick={close}><X size={16} /></IconButton>
      </div>

      {task.deletedAt && (
        <div className="notice amber">
          <Trash2 size={15} /><div style={{ flex: 1 }}>This task is in Trash.</div>
          <Button small icon={<RotateCcw size={13} />} onClick={() => act('task.restore', { id: task.id })}>Restore</Button>
        </div>
      )}

      <EditableText key={`t-${task.id}`} className="detail-title" value={task.title} label="Title" onSave={title => title && update({ title })} />

      <dl className="props">
        <dt><CircleDot size={13} />Status</dt>
        <dd><Select label="Status" value={task.status} options={TASK_STATUS} onChange={v => v && update({ status: v })} /></dd>
        <dt><Flag size={13} />Priority</dt>
        <dd><Select label="Priority" value={task.priority} options={PRIORITY} onChange={v => v && update({ priority: v })} /></dd>
        <dt><CalendarDays size={13} />Due</dt>
        <dd>
          <DateField wrapperClassName="prop-date" aria-label="Due date" value={task.dueDate ?? ''} onChange={e => update({ dueDate: e.target.value || null })} />
          <Button small variant={task.today ? undefined : 'quiet'} icon={<Sun size={12} />} aria-pressed={task.today} onClick={() => update({ today: !task.today, inbox: false })}>
            {task.today ? 'On Today' : 'Add to Today'}
          </Button>
        </dd>
        <dt><FolderKanban size={13} />Project</dt>
        <dd><Select label="Project" value={task.projectId} allowEmpty="No project" options={(projects ?? []).map(p => ({ value: p.id, label: p.name }))} onChange={v => update({ projectId: v, inbox: false })} /></dd>
        {(milestones?.length ?? 0) > 0 && <>
          <dt><Milestone size={13} />Milestone</dt>
          <dd><Select label="Milestone" value={task.milestoneId} allowEmpty="None" options={(milestones ?? []).map(m => ({ value: m.id, label: m.title }))} onChange={v => update({ milestoneId: v })} /></dd>
        </>}
        <dt><Users size={13} />Assignees</dt>
        <dd>
          {task.assignees.map(a => (
            <button key={a} type="button" className="pill outline" style={{ cursor: 'pointer', border: 0 }} title={`Unassign @${a}`}
              onClick={() => update({ assignees: task.assignees.filter(x => x !== a) })}>
              <Avatar login={a} />@{a} <X size={10} />
            </button>
          ))}
          <Menu label="Assign" onPick={(login: string) => update({ assignees: [...task.assignees, login] })}
            items={people.filter(p => !task.assignees.includes(p)).map(p => ({ value: p, label: `@${p}`, icon: <Avatar login={p} /> }))}
            trigger={props => people.filter(p => !task.assignees.includes(p)).length
              ? <Button small variant="quiet" icon={<Plus size={12} />} {...props}>Assign</Button>
              : <span className="faint" style={{ font: 'var(--t-meta)' }}>{auth ? 'Add members in Settings to assign others' : 'Connect GitHub to assign people'}</span>} />
        </dd>
        <dt><Link2 size={13} />Links</dt>
        <dd>
          {task.links.map(l => <LinkPill key={l} link={l} onRemove={() => update({ links: task.links.filter(x => x !== l) })} />)}
          {task.sourceUrl && <a className="pill outline" href={task.sourceUrl} target="_blank" rel="noreferrer">Source page</a>}
          <AddLink repo={projects?.find(p => p.id === task.projectId)?.repoFullName} existing={task.links} onAdd={link => update({ links: [...new Set([...task.links, link])] })} />
        </dd>
      </dl>

      <section className="section">
        <div className="section-head"><h2>Description</h2></div>
        <EditableText key={`d-${task.id}`} multiline className="textarea" value={task.description} label="Description"
          placeholder="Add context, acceptance criteria, links… Markdown is fine." onSave={description => update({ description })} />
      </section>

      {!task.parentId && (
        <section className="section">
          <div className="section-head"><h2>Subtasks <span className="count">{subtasks?.filter(s => s.status === 'Done').length ?? 0}/{subtasks?.length ?? 0}</span></h2></div>
          <div className="rows">
            {subtasks?.map(s => <TaskRow key={s.id} task={s} showProject={false} />)}
            <QuickAdd placeholder="Add a subtask…" defaults={{ parentId: task.id, projectId: task.projectId }} />
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Time</h2>
          <span className="mono muted">{tracked ? formatDuration(tracked, !!timing) : 'None tracked'}</span>
        </div>
      </section>

      <Comments targetType="task" targetId={task.id} />

      <section className="section">
        <div className="section-head"><h2>History</h2></div>
        <ol className="history">
          {history.slice(0, 12).map(h => (
            <li key={h.id}>
              {h.via === 'agent' ? <AiBadge /> : <Avatar login={h.actor} />}
              <span>{h.summary.replace(/ “.*?”/, '')}</span>
              <time className="faint" dateTime={h.at} title={new Date(h.at).toLocaleString()}>{ago(h.at)}</time>
            </li>
          ))}
          <li className="faint">Created {ago(task.createdAt)}{task.createdBy ? ` by @${task.createdBy}` : ''}</li>
        </ol>
      </section>
    </div>
  )
}

/** Text that edits in place and saves on blur (or Enter for single-line). */
export function EditableText({ value, onSave, multiline, className, label, placeholder, fit }: {
  value: string; onSave: (v: string) => void; multiline?: boolean; className?: string; label: string; placeholder?: string
  /** As wide as its text (a title in a header line), instead of filling the row. */
  fit?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setDraft(value), [value])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const size = () => {
      if (fit) { el.style.width = '0'; el.style.width = `${el.scrollWidth + 2}px` }
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight + 2}px`
    }
    size()
    // The web font can arrive after the first measure and is wider than the fallback.
    let live = true
    document.fonts?.ready.then(() => { if (live) size() })
    return () => { live = false }
  }, [draft, fit])
  const commit = () => { if (draft.trim() !== value.trim()) onSave(multiline ? draft : draft.trim()) }
  return (
    <textarea ref={ref} className={className} aria-label={label} value={draft} placeholder={placeholder} rows={1}
      onChange={e => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={e => {
        if (!multiline && e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() }
        if (e.key === 'Escape') { setDraft(value); e.stopPropagation(); (e.target as HTMLTextAreaElement).blur() }
      }} />
  )
}

/** owner/repo#12 → a link to the issue or PR. */
export function LinkPill({ link, onRemove }: { link: string; onRemove?: () => void }) {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(link)
  const url = m ? `https://github.com/${m[1]}/issues/${m[2]}` : link
  return (
    <span className="pill outline">
      <a href={url} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>{m ? `${m[1].split('/')[1]}#${m[2]}` : link.replace(/^https?:\/\//, '').slice(0, 32)}</a>
      {onRemove && <button type="button" aria-label={`Remove link ${link}`} onClick={onRemove} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', display: 'inline-flex' }}><X size={10} /></button>}
    </span>
  )
}

/**
 * Add a link: pick an open issue or PR from the project's linked repo (search by title or #number),
 * or type owner/repo#12 or any URL.
 */
export function AddLink({ onAdd, repo, existing = [] }: { onAdd: (link: string) => void; repo?: string | null; existing?: string[] }) {
  const auth = useAuth()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [issues, setIssues] = useState<IssueSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (!open || !repo || !auth || issues) return
    listIssues(repo).then(setIssues, e => setError((e as Error).message))
  }, [open, repo, auth, issues])

  if (!open) return <Button small variant="quiet" icon={<Plus size={12} />} onClick={() => setOpen(true)}>Link</Button>

  const q = value.trim().toLowerCase().replace(/^#/, '')
  const matches = (issues ?? [])
    .filter(i => !existing.includes(`${repo}#${i.number}`))
    .filter(i => !q || String(i.number).startsWith(q) || i.title.toLowerCase().includes(q))
    .slice(0, 8)
  // Forget the list on close so the next open shows issues opened since.
  const close = () => { setValue(''); setOpen(false); setActive(0); setIssues(null); setError(null) }
  const pick = (link: string) => { onAdd(link); close() }
  const listId = 'link-options'

  return (
    <div className="link-picker">
      <form onSubmit={e => {
        e.preventDefault()
        if (matches[active] && !/[/:]/.test(value)) return pick(`${repo}#${matches[active].number}`)
        const v = normaliseLink(value)
        if (v) pick(v)
      }}>
        <input className="input" autoFocus value={value} role="combobox" aria-expanded={matches.length > 0} aria-controls={listId}
          aria-activedescendant={matches[active] ? `link-opt-${matches[active].number}` : undefined}
          onChange={e => { setValue(e.target.value); setActive(0) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, matches.length - 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)) }
            if (e.key === 'Escape') { e.stopPropagation(); close() }
          }}
          onBlur={() => setTimeout(() => !value && close(), 150)}
          placeholder={repo && auth ? `Search ${repo.split('/')[1]} issues and PRs, or paste a URL` : 'owner/repo#12 or a URL'}
          aria-label="Issue, PR or URL" />
      </form>
      {repo && auth && (
        <ScrollArea className="link-options" innerClassName="link-options-list" id={listId} role="listbox" aria-label={`Open issues and PRs in ${repo}`} focusable={false}>
          {error ? <p className="faint">{error}</p>
            : !issues ? <p className="faint">Loading {repo}…</p>
              : matches.length ? matches.map((i, n) => (
                <button key={i.number} id={`link-opt-${i.number}`} type="button" role="option" aria-selected={n === active}
                  onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(n)} onClick={() => pick(`${repo}#${i.number}`)}>
                  {i.isPr ? <GitPullRequest size={13} /> : <CircleDot size={13} />}
                  <span className="mono faint">#{i.number}</span>
                  <span className="link-option-title">{i.title}</span>
                </button>
              )) : <p className="faint">{q ? 'No open issue or PR matches. Press Enter to add what you typed.' : 'No open issues or PRs.'}</p>}
        </ScrollArea>
      )}
    </div>
  )
}

export function normaliseLink(input: string) {
  const v = input.trim()
  const gh = /^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)/.exec(v)
  return gh ? `${gh[1]}#${gh[2]}` : v
}

export { Pill }
