import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Bot, Github, History, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { db } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type EntityRecord, type EntityType, type Via } from '../../core/model/schemas'
import { Page } from '../../app/Shell'
import { ago, plural } from '../../app/format'
import { act, undo, useProjects } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { Avatar, Button, EmptyState, Segmented, Skeleton } from '../../ui'

/** Who did it: a person, an agent, GitHub, or an edit in the backup repo. */
export function ActorMark({ via, actor }: { via: Via; actor: string | null }) {
  if (via === 'agent') return <span className="feed-icon agent" title={actor ?? 'Agent'}><Bot size={13} /></span>
  if (via === 'github') return <span className="feed-icon" title="GitHub"><Github size={13} /></span>
  if (via === 'repo' || via === 'system') return <span className="feed-icon" title="Backup"><Archive size={13} /></span>
  return <Avatar login={actor} />
}

export function ActivityFeed({ projectId, limit = 100, only }: { projectId?: string; limit?: number; only?: 'agent' | null }) {
  const projects = useProjects()
  const data = useLiveQuery(async () => {
    const list = await db.activity.orderBy('at').reverse().filter(a => (!projectId || a.projectId === projectId) && (!only || a.via === only)).limit(limit).toArray()
    const runs = await db.runs.bulkGet(list.map(a => a.id))
    return list.map((a, i) => ({ ...a, undoable: runs[i]?.status === 'done' }))
  }, [projectId, limit, only])
  if (!data) return <Skeleton />
  if (!data.length) return <EmptyState icon={<History size={18} />} title="Nothing has happened yet">Every change shows up here, yours, your agents’ and GitHub’s, with Undo.</EmptyState>
  return (
    <ol className="feed">
      {data.map(a => (
        <li key={a.id}>
          <ActorMark via={a.via} actor={a.actor} />
          <span className="feed-text"><strong>{a.via === 'ui' ? (a.actor ? `@${a.actor}` : 'You') : a.actor ?? (a.via === 'agent' ? 'Agent' : a.via === 'github' ? 'GitHub' : 'Backup')}</strong> <span>{a.summary.charAt(0).toLowerCase() + a.summary.slice(1)}</span></span>
          {!projectId && a.projectId && <span className="faint hide-narrow">{projects?.find(p => p.id === a.projectId)?.name}</span>}
          {a.undoable && <Button small variant="quiet" className="feed-undo" icon={<Undo2 size={12} />} onClick={() => undo([a.id])}>Undo</Button>}
          <time className="faint" dateTime={a.at} title={new Date(a.at).toLocaleString()}>{ago(a.at)}</time>
        </li>
      ))}
    </ol>
  )
}

export function ActivityPage() {
  const [only, setOnly] = useState<'all' | 'agent'>('all')
  return (
    <Page title="Activity" icon={History} narrow views={<Segmented size="s" label="Show" value={only} onChange={setOnly} options={[{ value: 'all', label: 'Everything' }, { value: 'agent', label: 'Agents' }]} />}>
      <ActivityFeed only={only === 'agent' ? 'agent' : null} limit={200} />
    </Page>
  )
}

export function Trash() {
  const projects = useProjects()
  const items = useLiveQuery(async () => {
    const all: { type: EntityType; record: EntityRecord }[] = []
    for (const type of ENTITY_TYPES) for (const record of await db.entityTable(type).filter(r => !!r.deletedAt).toArray()) all.push({ type, record })
    // What went to Trash with a project or task comes back with it, so only the top one is listed.
    const gone = new Map(all.map(i => [i.record.id, i.record.deletedAt]))
    const withParent = (r: any) => [r.projectId, r.parentId, r.taskId].some(id => id && gone.get(id) === r.deletedAt)
    return all.filter(i => !withParent(i.record)).sort((a, b) => b.record.deletedAt!.localeCompare(a.record.deletedAt!))
  }, [])
  const titleOf = (type: EntityType, r: any) => String(r[ENTITY_META[type].titleField] || r.body?.split('\n')[0] || ENTITY_META[type].label)
  return (
    <Page title="Trash" icon={Trash2} narrow count={items?.length} actions={!!items?.length && <Button variant="danger" onClick={() =>
      confirmAction('Delete everything in Trash?', `${plural(items.length, 'item')} will be deleted for good, here and in the backup.`, 'Delete forever', () => act('trash.empty', {}))}>Empty Trash</Button>}>
      {!items ? <Skeleton /> : items.length ? (
        <div className="rows">
          {items.map(({ type, record }) => (
            <div key={record.id} className="row">
              <div className="row-main"><span className="row-title">{titleOf(type, record)}</span><span className="key">{ENTITY_META[type].label}</span></div>
              <div className="row-meta">
                <span className="hide-narrow">{projects?.find(p => p.id === (record as any).projectId)?.name}</span>
                <span className="hide-narrow">{ago(record.deletedAt!)}</span>
                <Button small icon={<RotateCcw size={12} />} onClick={() => act(`${type}.restore`, { id: record.id })}>Restore</Button>
              </div>
            </div>
          ))}
        </div>
      ) : <EmptyState icon={<Trash2 size={18} />} title="Trash is empty">What you delete lands here first, so a mistake is one click from undone.</EmptyState>}
    </Page>
  )
}
