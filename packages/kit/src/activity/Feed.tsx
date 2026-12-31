import { isOn } from '@devflow/core/modules/flags'
import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, CircleAlert, Github, KeyRound, List, Sparkles, Undo2 } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { ENTITY_META, ENTITY_TYPES, type Activity, type Via } from '@devflow/core/model/schemas'
import { readLog } from '@devflow/core/log/log'
import { Section } from '../layout/Section'
import { ago, personOf, useAccount } from '../data/format'
import { undo, useProjects } from '../data/hooks'
import { Avatar, Button, DataTable, EmptyState, Ghost, pageViewKey, type TableColumn, Segmented, type TableFilter, useGhosted } from '@devflow/ui'
import { projectOptions } from '../forms/options'
import { STAND_IN } from '../data/samples'
import { changedText, entryOf, EVENT_LABELS, type Entry } from './entries'

/** Who did it: a person, an agent, GitHub, or an edit in the backup repo. `me` is who is signed in: what they did before that has no name on it, and is theirs too. */
export function ActorMark({ via, actor, me }: { via: Via; actor: string | null; me: ReturnType<typeof useAccount> }) {
  if (via === 'agent') return <span className="feed-icon agent" title={actor ?? 'Agent'}><Bot size={13} /></span>
  if (via === 'github') return <span className="feed-icon" title="GitHub"><Github size={13} /></span>
  if (via === 'repo' || via === 'system') return <span className="feed-icon" title="Backup"><Archive size={13} /></span>
  return me && personOf(actor, me.login) === 'You' ? <Avatar login={me.login} url={me.avatarUrl} /> : <Avatar login={actor} />
}

/** The order of `orderBy('at').reverse()`, for rows that were read at once. */
export const newestFirst = (a: Activity, b: Activity) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1)

const dayOf = (at: string) => {
  const d = new Date(at), key = d.toDateString(), now = new Date()
  if (key === now.toDateString()) return 'Today'
  if (key === new Date(now.getTime() - 864e5).toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
const KEPT = 2000
const SHOW_KEY = 'devflow-activity-show'
type Show = 'all' | 'changes'
const HAPPENED: Entry[] = STAND_IN.task.slice(0, 12).map((t, i) => ({ id: t.id, at: new Date(Date.now() - i * 5 * 36e5).toISOString(), actor: 'someone', via: 'ui', action: 'task.update', summary: `Changed “${t.title}”`, projectId: t.projectId, targets: [], undoable: false }))
function whoOf(a: Entry, me?: string) {
  if (a.event && a.event !== 'change') return EVENT_LABELS[a.event]
  if (a.via === 'ui') return personOf(a.actor, me) === 'You' ? 'You' : `@${a.actor}`
  return a.actor ?? (a.via === 'agent' ? 'Agent' : a.via === 'github' ? 'GitHub' : 'Backup')
}
const ABOUT = { ...EVENT_LABELS, ...Object.fromEntries(ENTITY_TYPES.map(t => [t, ENTITY_META[t].label])), repo: 'GitHub repo', other: 'Something else' } as Record<string, string>
function aboutOf(a: Entry) {
  if (a.event && a.event !== 'change') return a.event
  const type = a.action.split('.')[0], target = a.targets[0]?.type
  if (type in ABOUT) return type
  if (a.action.startsWith('github') || ['issue', 'pr', 'branch'].includes(type)) return 'repo'
  return target && target in ABOUT ? target : 'other'
}
const timeOf = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** What happened, newest first: by day, or as a table. In one project, or everywhere. */
export function ActivityFeed({ projectId }: { projectId?: string }) {
  const [show, setShow] = useState<Show>(() => (localStorage.getItem(SHOW_KEY) === 'changes' ? 'changes' : 'all')), all = !projectId && show === 'all'
  const pick = (next: Show) => { setShow(next); try { localStorage.setItem(SHOW_KEY, next) } catch { /* full */ } }
  const auth = useAccount(), me = auth?.login
  const projects = useProjects()
  const ghosted = useGhosted()
  const read = useLiveQuery(async () => {
    if (ghosted) return undefined
    // Read at once where it can be: one by one, and a question for each about its undo, was thousands of requests.
    const list = projectId ? (await db.activity.where('projectId').equals(projectId).toArray()).sort(newestFirst).slice(0, KEPT) : await db.activity.orderBy('at').reverse().limit(KEPT).toArray()
    const kept = new Set(await db.runs.toCollection().primaryKeys()), some = list.filter(a => kept.has(a.id)).map(a => a.id)
    const undoable = new Set((await db.runs.bulkGet(some)).flatMap(r => (r?.status === 'done' ? [r.id] : [])))
    return list.map((a): Entry => ({ ...a, undoable: undoable.has(a.id) }))
  }, [projectId])
  // On its own: what is kept beside the changes is in another database.
  const events = useLiveQuery(async () => (all && !ghosted ? (await readLog(KEPT)).map(entryOf) : []), [all])
  const data = useMemo(() => (ghosted ? HAPPENED : read && events && (events.length ? [...read, ...events].sort(newestFirst).slice(0, KEPT) : read)), [ghosted, read, events])
  const nameOf = (a: Activity) => projects?.find(p => p.id === a.projectId)?.name
  const columns = useMemo<TableColumn<Entry>[]>(() => [
    { id: 'what', header: 'What', hideable: false, searchValue: a => a.summary, cell: a => <What entry={a} /> },
    { id: 'who', header: 'Who', width: '11rem', sortValue: a => whoOf(a, me), cell: a => <span className="feed-who"><EntryMark entry={a} me={auth} />{whoOf(a, me)}</span> },
    { id: 'about', header: 'About', width: '8rem', sortValue: a => ABOUT[aboutOf(a)], searchValue: () => '', cell: a => ABOUT[aboutOf(a)] },
    ...(projectId || !isOn('projects') ? [] : [{ id: 'project', header: 'Project', width: '10rem', sortValue: nameOf, cell: (a: Entry) => nameOf(a) ?? <span className="faint">—</span> }]),
    { id: 'at', header: 'When', width: '9rem', align: 'end', sortValue: a => new Date(a.at), cell: a => <time className="muted" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{ago(a.at)}</time> },
  ], [projectId, projects, auth])
  const filters = useMemo<TableFilter<Entry>[]>(() => [
    { id: 'via', label: 'Who', options: [{ value: 'ui', label: 'People' }, { value: 'agent', label: 'Agents' }, { value: 'github', label: 'GitHub' }, { value: 'repo', label: 'Backup' }], value: a => (a.via === 'system' ? 'repo' : a.via) },
    { id: 'about', label: 'About', options: [...new Set((data ?? []).map(aboutOf))].map(value => ({ value, label: ABOUT[value] })).sort((a, b) => a.label.localeCompare(b.label)), value: aboutOf },
    ...(projectId || !isOn('projects') ? [] : [{ id: 'project', label: 'Project', options: projectOptions(projects ?? []), value: (a: Entry) => a.projectId }]),
    { kind: 'date-range', id: 'at', label: 'When', value: a => new Date(a.at) },
  ], [data, projectId, projects])
  if (!data) return <Ghost><ActivityFeed projectId={projectId} /></Ghost>
  if (!data.length && (all || projectId)) return <Ghost on={false}><EmptyState art="history" title="Nothing has happened yet">Changes show up here.</EmptyState></Ghost>
  const lead = !projectId && <Segmented size="s" label="Show" value={show} onChange={pick} options={[{ value: 'all', label: 'Everything' }, { value: 'changes', label: 'Changes' }]} />
  const undoButton = (a: Entry) => a.undoable && <Button small variant="quiet" className="feed-undo" aria-label="Undo" icon={<Undo2 size={12} />} onClick={() => undo([a.id])}>Undo</Button>
  return (
    <Ghost on={false}><DataTable label="Activity" noun={all ? ['entry', 'entries'] : ['change', 'changes']}
      data={data} columns={columns} filters={filters} getRowId={a => a.id} searchPlaceholder="Find a change…" persistKey={pageViewKey('activity', projectId)}
      lead={lead} cards={false} defaultView="list" pageSizes={[25, 50, 100]} defaultState={{ pageSize: 50 }} rowActions={undoButton}
      bulkActions={rows => [{ id: 'undo', label: 'Undo', icon: <Undo2 size={15} />, disabled: !rows.some(a => a.undoable), run: (some, clear) => { void undo(some.filter(a => a.undoable).map(a => a.id).reverse()); clear() } }]}
      views={[{ id: 'list', label: 'By day', icon: <List size={14} />, paged: true, render: (shown, { tick }) => <Days entries={shown} tick={tick} undo={undoButton} nameOf={projectId ? undefined : nameOf} /> }]} /></Ghost>
  )
}

const ICONS = { backup: Archive, account: KeyRound, app: Sparkles, problem: CircleAlert }
function EntryMark({ entry: a, me }: { entry: Entry; me: ReturnType<typeof useAccount> }) {
  if (!a.event || a.event === 'change') return <ActorMark via={a.via} actor={a.actor} me={me} />
  const Icon = ICONS[a.event]
  return <span className="feed-icon" data-kind={a.event} aria-hidden="true"><Icon size={13} /></span>
}
/** What happened, how often, and what it was before. */
function What({ entry: a, low }: { entry: Entry; low?: boolean }) {
  const changed = changedText(a)
  return <span>{low ? a.summary.charAt(0).toLowerCase() + a.summary.slice(1) : a.summary}{(a.times ?? 1) > 1 && <span className="faint"> · {a.times} times</span>}
    {changed && <small className="feed-changed">{changed}</small>}</span>
}

function Days({ entries, tick, undo, nameOf }: { entries: Entry[]; tick: (a: Entry) => React.ReactNode; undo: (a: Entry) => React.ReactNode; nameOf?: (a: Entry) => string | undefined }) {
  const auth = useAccount(), me = auth?.login
  // In the order they come in; a day is named again when the order isn't by time.
  const days: [string, Entry[]][] = []
  for (const a of entries) { const d = dayOf(a.at); if (days.at(-1)?.[0] !== d) days.push([d, []]); days.at(-1)![1].push(a) }
  return <>{days.map(([d, list]) => (
    <Section key={list[0].id} title={d}>
      <ol className="feed">
        {list.map(a => (
          <li key={a.id}>
            {tick(a)}
            <EntryMark entry={a} me={auth} />
            <span className="feed-text"><strong>{whoOf(a, me)}</strong> <What entry={a} low={!a.event || a.event === 'change'} /></span>
            {nameOf?.(a) && <span className="faint hide-narrow">{nameOf(a)}</span>}
            {undo(a)}
            <time className="faint" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{d === 'Today' || d === 'Yesterday' ? timeOf(a.at) : ago(a.at)}</time>
          </li>
        ))}
      </ol>
    </Section>
  ))}</>
}
