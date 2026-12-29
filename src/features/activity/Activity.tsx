import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, CircleAlert, Github, History, KeyRound, List, RotateCcw, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { db } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type Activity, type Doc, type EntityRecord, type EntityType, type Via } from '../../core/model/schemas'
import { Page, Section } from '../../app/Shell'
import { ago, personOf, plural, useAuth } from '../../app/format'
import { act, actMany, undo, useProjects } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { getTrashDays } from '../../core/storage/trash'
import { href } from '../../app/router'
import { Avatar, Button, DataTable, EmptyState, Ghost, IconButton, pageViewKey, SearchField, Segmented, type TableColumn, type TableFilter, useGhosted, useTicks, Paged } from '../../ui'
import { projectOptions } from '../../app/options'
import { STAND_IN } from '../../app/samples'
import { readLog } from '../../core/log/log'
import { changedText, entryOf, EVENT_LABELS, type Entry } from './entries'
import { StoreMark } from '../docs/StoreMark'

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
const newestFirst = (a: Activity, b: Activity) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1)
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
  const auth = useAuth(), me = auth?.login
  const projects = useProjects()
  const ghosted = useGhosted()
  const read = useLiveQuery(async () => {
    if (ghosted) return undefined
    const list = await db.activity.orderBy('at').reverse().filter(a => !projectId || a.projectId === projectId).limit(KEPT).toArray()
    const runs = await db.runs.bulkGet(list.map(a => a.id))
    return list.map((a, i): Entry => ({ ...a, undoable: runs[i]?.status === 'done' }))
  }, [projectId])
  // On its own: what is kept beside the changes is in another database.
  const events = useLiveQuery(async () => (all && !ghosted ? (await readLog(KEPT)).map(entryOf) : []), [all])
  const data = useMemo(() => (ghosted ? HAPPENED : read && events && (events.length ? [...read, ...events].sort(newestFirst).slice(0, KEPT) : read)), [ghosted, read, events])
  const nameOf = (a: Activity) => projects?.find(p => p.id === a.projectId)?.name
  const columns = useMemo<TableColumn<Entry>[]>(() => [
    { id: 'what', header: 'What', hideable: false, searchValue: a => a.summary, cell: a => <What entry={a} /> },
    { id: 'who', header: 'Who', width: '11rem', sortValue: a => whoOf(a, me), cell: a => <span className="feed-who"><EntryMark entry={a} me={auth} />{whoOf(a, me)}</span> },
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
function EntryMark({ entry: a, me }: { entry: Entry; me: ReturnType<typeof useAuth> }) {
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

export const ActivityPage = () => <Page title="Activity" icon={History}><ActivityFeed /></Page>

const TRASHED = STAND_IN.task.slice(0, 5).map(t => ({ type: 'task' as EntityType, record: { ...t, deletedAt: t.createdAt } as EntityRecord }))
type Trashed = { type: EntityType; record: EntityRecord }
export function Trash() {
  const projects = useProjects()
  const [search, setSearch] = useState(''), words = search.trim().toLowerCase()
  const days = useLiveQuery(getTrashDays, [])
  const items = useLiveQuery(async () => {
    const all: { type: EntityType; record: EntityRecord }[] = []
    for (const type of ENTITY_TYPES) for (const record of await db.entityTable(type).filter(r => !!r.deletedAt).toArray()) all.push({ type, record })
    // What went to Trash with a project or task comes back with it, so only the top one is listed.
    const gone = new Map(all.map(i => [i.record.id, i.record.deletedAt]))
    const withParent = (r: any) => [r.projectId, r.parentId, r.taskId, r.folderId, r.routineId].some(id => id && gone.get(id) === r.deletedAt)
    return all.filter(i => !withParent(i.record)).sort((a, b) => b.record.deletedAt!.localeCompare(a.record.deletedAt!))
  }, [])
  const titleOf = (type: EntityType, r: any) => String(r[ENTITY_META[type].titleField] || r.body?.split('\n')[0] || ENTITY_META[type].label)
  const shown = items?.filter(({ type, record }) => !words || `${titleOf(type, record)} ${ENTITY_META[type].label} ${projects?.find(p => p.id === (record as any).projectId)?.name ?? ''}`.toLowerCase().includes(words))
  const listed = shown ?? []
  const ticks = useTicks<Trashed>({ items: listed, loading: !items, idOf: i => i.record.id, noun: ['item', 'items'], name: 'Trash', actions: () => [
    { id: 'restore', label: 'Restore', icon: <RotateCcw size={15} />, run: async (some, clear) => {
      for (const type of new Set(some.map(i => i.type))) { const mine = some.filter(i => i.type === type), noun = ENTITY_META[type].label.toLowerCase(); await actMany(`${type}.restore`, mine.map(i => ({ id: i.record.id })), n => `Restored ${plural(n, noun)}`) }
      clear()
    } },
    { id: 'gone', label: 'Delete forever…', icon: <Trash2 size={15} />, danger: true, run: (some, clear) => confirmAction(`Delete ${plural(some.length, 'item')} forever?`, 'This can’t be undone.', 'Delete forever', async () => { if (await act('trash.empty', { ids: some.map(i => i.record.id) })) clear() }) },
  ], table: { Title: i => titleOf(i.type, i.record), Kind: i => ENTITY_META[i.type].label, Project: i => projects?.find(p => p.id === (i.record as any).projectId)?.name ?? '', 'In Trash since': i => i.record.deletedAt } })
  return (
    <Page title="Trash" icon={Trash2} count={items?.length} actions={!!items?.length && <Button variant="danger" onClick={() =>
      confirmAction('Delete everything in Trash?', `${plural(items.length, 'item')} will be deleted for good.`, 'Delete forever', () => act('trash.empty', {}))}>Empty Trash</Button>}>
      {!!items?.length && <div className="toolbar">{ticks.all}<SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find in Trash…" aria-label="Find in Trash" />
        <p className="muted trash-note">{days ? `Deleted for good after ${days} days. ` : 'Kept until you delete them. '}<a href={href('settings/data')}>Change</a></p></div>}
      <Ghost on={!items}>{items && items.length > 0 && !shown!.length ? <EmptyState art="search" title="Nothing in Trash matches">Try another word.</EmptyState> : !items || items.length ? (
        <div className="stack"><Paged items={shown ?? TRASHED} noun={['item', 'items']}>{page => <div className="rows">
          {page.map(({ type, record }) => (
            <div key={record.id} className="row">
              {ticks.box({ type, record })}
              <div className="row-main"><span className="row-title">{titleOf(type, record)}</span><span className="key">{ENTITY_META[type].label}</span>{type === 'doc' && <StoreMark doc={record as Doc} className="faint" />}</div>
              <div className="row-meta">
                <span className="hide-narrow">{projects?.find(p => p.id === (record as any).projectId)?.name}</span>
                <span className="hide-narrow">{ago(record.deletedAt!)}</span>
                <Button small icon={<RotateCcw size={12} />} onClick={() => act(`${type}.restore`, { id: record.id })}>Restore</Button>
                <IconButton small label={`Delete “${titleOf(type, record)}” forever`} onClick={() => confirmAction(`Delete “${titleOf(type, record)}” forever?`, 'This can’t be undone.', 'Delete forever', () => act('trash.empty', { ids: [record.id] }))}><Trash2 size={13} /></IconButton>
              </div>
            </div>
          ))}
        </div>}</Paged>{ticks.dock}</div>
      ) : <EmptyState art="trash" title="Trash is empty">Deleted things show up here.</EmptyState>}</Ghost>
    </Page>
  )
}
