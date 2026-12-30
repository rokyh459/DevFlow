import React, { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, Github, History, List, Undo2 } from 'lucide-react'
import { db } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type Activity, type Via } from '../../core/model/schemas'
import { Page, Section } from '../../app/Shell'
import { ago, personOf, useAuth } from '../../app/format'
import { undo, useProjects } from '../../app/hooks'
import { Avatar, Button, DataTable, EmptyState, Ghost, pageViewKey, type TableColumn, type TableFilter, useGhosted } from '../../ui'
import { projectOptions } from '../../app/options'
import { STAND_IN } from '../../app/samples'

/** Who did it: a person, an agent, GitHub, or an edit in the backup repo. `me` is who is signed in: what they did before that has no name on it, and is theirs too. */
export function ActorMark({ via, actor, me }: { via: Via; actor: string | null; me: ReturnType<typeof useAuth> }) {
  if (via === 'agent') return <span className="feed-icon agent" title={actor ?? 'Agent'}><Bot size={13} /></span>
  if (via === 'github') return <span className="feed-icon" title="GitHub"><Github size={13} /></span>
  if (via === 'repo' || via === 'system') return <span className="feed-icon" title="Backup"><Archive size={13} /></span>
  return me && personOf(actor, me.login) === 'You' ? <Avatar login={me.login} url={me.avatarUrl} /> : <Avatar login={actor} />
}

const dayOf = (at: string) => {
  const d = new Date(at), key = d.toDateString(), now = new Date()
  if (key === now.toDateString()) return 'Today'
  if (key === new Date(now.getTime() - 864e5).toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
const KEPT = 2000
type Entry = Activity & { undoable: boolean }
const HAPPENED: Entry[] = STAND_IN.task.slice(0, 12).map((t, i) => ({ id: t.id, at: new Date(Date.now() - i * 5 * 36e5).toISOString(), actor: 'someone', via: 'ui', action: 'task.update', summary: `Changed “${t.title}”`, projectId: t.projectId, targets: [], undoable: false }))
const whoOf = (a: Activity, me?: string) => (a.via === 'ui' ? (personOf(a.actor, me) === 'You' ? 'You' : `@${a.actor}`) : a.actor ?? (a.via === 'agent' ? 'Agent' : a.via === 'github' ? 'GitHub' : 'Backup'))
const ABOUT = { ...Object.fromEntries(ENTITY_TYPES.map(t => [t, ENTITY_META[t].label])), repo: 'GitHub repo', other: 'Something else' } as Record<string, string>
const aboutOf = (a: Activity) => { const type = a.action.split('.')[0]; return type in ABOUT ? type : a.action.startsWith('github') || ['issue', 'pr', 'branch'].includes(type) ? 'repo' : a.targets[0]?.type && a.targets[0].type in ABOUT ? a.targets[0].type : 'other' }
const timeOf = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** What happened, newest first: by day, or as a table. In one project, or everywhere. */
export function ActivityFeed({ projectId }: { projectId?: string }) {
  const auth = useAuth(), me = auth?.login
  const projects = useProjects()
  const ghosted = useGhosted()
  const read = useLiveQuery(async () => {
    if (ghosted) return undefined
    const list = await db.activity.orderBy('at').reverse().filter(a => !projectId || a.projectId === projectId).limit(KEPT).toArray()
    const runs = await db.runs.bulkGet(list.map(a => a.id))
    return list.map((a, i): Entry => ({ ...a, undoable: runs[i]?.status === 'done' }))
  }, [projectId])
  const data = ghosted ? HAPPENED : read
  const nameOf = (a: Activity) => projects?.find(p => p.id === a.projectId)?.name
  const columns = useMemo<TableColumn<Entry>[]>(() => [
    { id: 'what', header: 'What', hideable: false, searchValue: a => a.summary, cell: a => a.summary },
    { id: 'who', header: 'Who', width: '11rem', sortValue: a => whoOf(a, me), cell: a => <span className="feed-who"><ActorMark via={a.via} actor={a.actor} me={auth} />{whoOf(a, me)}</span> },
    { id: 'about', header: 'About', width: '8rem', sortValue: a => ABOUT[aboutOf(a)], searchValue: () => '', cell: a => ABOUT[aboutOf(a)] },
    ...(projectId ? [] : [{ id: 'project', header: 'Project', width: '10rem', sortValue: nameOf, cell: (a: Entry) => nameOf(a) ?? <span className="faint">—</span> }]),
    { id: 'at', header: 'When', width: '9rem', align: 'end', sortValue: a => new Date(a.at), cell: a => <time className="muted" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{ago(a.at)}</time> },
  ], [projectId, projects, auth])
  const filters = useMemo<TableFilter<Entry>[]>(() => [
    { id: 'via', label: 'Who', options: [{ value: 'ui', label: 'People' }, { value: 'agent', label: 'Agents' }, { value: 'github', label: 'GitHub' }, { value: 'repo', label: 'Backup' }], value: a => (a.via === 'system' ? 'repo' : a.via) },
    { id: 'about', label: 'About', options: [...new Set((data ?? []).map(aboutOf))].map(value => ({ value, label: ABOUT[value] })).sort((a, b) => a.label.localeCompare(b.label)), value: aboutOf },
    ...(projectId ? [] : [{ id: 'project', label: 'Project', options: projectOptions(projects ?? []), value: (a: Entry) => a.projectId }]),
    { kind: 'date-range', id: 'at', label: 'When', value: a => new Date(a.at) },
  ], [data, projectId, projects])
  if (!data) return <Ghost><ActivityFeed projectId={projectId} /></Ghost>
  if (!data.length) return <Ghost on={false}><EmptyState art="history" title="Nothing has happened yet">Changes show up here.</EmptyState></Ghost>
  const undoButton = (a: Entry) => a.undoable && <Button small variant="quiet" className="feed-undo" aria-label="Undo" icon={<Undo2 size={12} />} onClick={() => undo([a.id])}>Undo</Button>
  return (
    <Ghost on={false}><DataTable label="Activity" noun={['change', 'changes']} data={data} columns={columns} filters={filters} getRowId={a => a.id} searchPlaceholder="Find a change…" persistKey={pageViewKey('activity', projectId)}
      cards={false} defaultView="list" pageSizes={[25, 50, 100]} defaultState={{ pageSize: 50 }} rowActions={undoButton}
      bulkActions={rows => [{ id: 'undo', label: 'Undo', icon: <Undo2 size={15} />, disabled: !rows.some(a => a.undoable), run: (some, clear) => { void undo(some.filter(a => a.undoable).map(a => a.id).reverse()); clear() } }]}
      views={[{ id: 'list', label: 'By day', icon: <List size={14} />, paged: true, render: (shown, { tick }) => <Days entries={shown} tick={tick} undo={undoButton} nameOf={projectId ? undefined : nameOf} /> }]} /></Ghost>
  )
}

function Days({ entries, tick, undo, nameOf }: { entries: Entry[]; tick: (a: Entry) => React.ReactNode; undo: (a: Entry) => React.ReactNode; nameOf?: (a: Entry) => string | undefined }) {
  const auth = useAuth(), me = auth?.login
  // In the order they come in; a day is named again when the order isn't by time.
  const days: [string, Entry[]][] = []
  for (const a of entries) { const d = dayOf(a.at); if (days.at(-1)?.[0] !== d) days.push([d, []]); days.at(-1)![1].push(a) }
  return <>{days.map(([d, list]) => (
    <Section key={list[0].id} title={d}>
      <ol className="feed">
        {list.map(a => (
          <li key={a.id}>
            {tick(a)}
            <ActorMark via={a.via} actor={a.actor} me={auth} />
            <span className="feed-text"><strong>{whoOf(a, me)}</strong> <span>{a.summary.charAt(0).toLowerCase() + a.summary.slice(1)}</span></span>
            {nameOf?.(a) && <span className="faint hide-narrow">{nameOf(a)}</span>}
            {undo(a)}
            <time className="faint" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{d === 'Today' || d === 'Yesterday' ? timeOf(a.at) : ago(a.at)}</time>
          </li>
        ))}
      </ol>
    </Section>
  ))}</>
}

export const ActivityPage = () => <Page title="Activity" icon={History}><ActivityFeed /></Page>
