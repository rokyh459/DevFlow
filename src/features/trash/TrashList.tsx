import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { RotateCcw, Trash2 } from 'lucide-react'
import { db } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type Doc, type EntityRecord, type EntityType } from '../../core/model/schemas'
import { ago, plural } from '../../app/format'
import { act, actMany, useProjects } from '../../app/hooks'
import { STAND_IN } from '../../app/samples'
import { StoreMark } from '../docs/StoreMark'
import { confirmAction } from '../../app/FormDialog'
import { Button, EmptyState, Ghost, IconButton, Paged, SearchField, useTicks } from '../../ui'

type Trashed = { type: EntityType; record: EntityRecord }
/** Any record, by the links it may have. */
type Linked = EntityRecord & { projectId?: string | null; parentId?: string | null; taskId?: string | null; folderId?: string | null; routineId?: string | null; body?: string }
const TRASHED = STAND_IN.task.slice(0, 5).map(t => ({ type: 'task' as EntityType, record: { ...t, deletedAt: t.createdAt } as EntityRecord }))
const titleOf = (type: EntityType, r: Linked) => String((r as Record<string, unknown>)[ENTITY_META[type].titleField] || r.body?.split('\n')[0] || ENTITY_META[type].label)

/** What is in Trash, the newest first; undefined while it is read. */
export function useTrashed() {
  return useLiveQuery(async () => {
    const all: Trashed[] = []
    for (const type of ENTITY_TYPES) for (const record of await db.entityTable(type).toArray()) if (record.deletedAt) all.push({ type, record })
    // What went to Trash with a project or task comes back with it, so only the top one is listed.
    const gone = new Map(all.map(i => [i.record.id, i.record.deletedAt]))
    const withParent = (r: Linked) => [r.projectId, r.parentId, r.taskId, r.folderId, r.routineId].some(id => id && gone.get(id) === r.deletedAt)
    return all.filter(i => !withParent(i.record)).sort((a, b) => b.record.deletedAt!.localeCompare(a.record.deletedAt!))
  }, [])
}

export const EmptyTrash = ({ count, small }: { count: number; small?: boolean }) => (
  <Button variant="danger" small={small} onClick={() =>
    confirmAction('Delete everything in Trash?', `${plural(count, 'item')} will be deleted for good.`, 'Delete forever', () => act('trash.empty', {}))}>Empty Trash</Button>
)

/** The things in Trash, to find, restore or delete for good: on its page and in Settings. `note` goes beside the search. */
export function TrashList({ items, note }: { items?: Trashed[]; note?: ReactNode }) {
  const projects = useProjects(), [search, setSearch] = useState(''), words = search.trim().toLowerCase()
  const shown = items?.filter(({ type, record }) => !words || `${titleOf(type, record)} ${ENTITY_META[type].label} ${projects?.find(p => p.id === (record as Linked).projectId)?.name ?? ''}`.toLowerCase().includes(words))
  const listed = shown ?? []
  const ticks = useTicks<Trashed>({ items: listed, loading: !items, idOf: i => i.record.id, noun: ['item', 'items'], name: 'Trash', actions: () => [
    { id: 'restore', label: 'Restore', icon: <RotateCcw size={15} />, run: async (some, clear) => {
      for (const type of new Set(some.map(i => i.type))) { const mine = some.filter(i => i.type === type), noun = ENTITY_META[type].label.toLowerCase(); await actMany(`${type}.restore`, mine.map(i => ({ id: i.record.id })), n => `Restored ${plural(n, noun)}`) }
      clear()
    } },
    { id: 'gone', label: 'Delete forever…', icon: <Trash2 size={15} />, danger: true, run: (some, clear) => confirmAction(`Delete ${plural(some.length, 'item')} forever?`, 'This can’t be undone.', 'Delete forever', async () => { if (await act('trash.empty', { ids: some.map(i => i.record.id) })) clear() }) },
  ], table: { Title: i => titleOf(i.type, i.record), Kind: i => ENTITY_META[i.type].label, Project: i => projects?.find(p => p.id === (i.record as Linked).projectId)?.name ?? '', 'In Trash since': i => i.record.deletedAt } })
  return (
    <>
      {!!items?.length && <div className="toolbar">
        {ticks.all}
        <SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find in Trash…" aria-label="Find in Trash" />
        {note}
      </div>}
      <Ghost on={!items}>{items && items.length > 0 && !shown!.length ? <EmptyState art="search" title="Nothing in Trash matches">Try another word.</EmptyState> : !items || items.length ? (
        <div className="stack"><Paged items={shown ?? TRASHED} noun={['item', 'items']}>{page => <div className="rows">
          {page.map(({ type, record }) => (
            <div key={record.id} className="row">
              {ticks.box({ type, record })}
              <div className="row-main"><span className="row-title">{titleOf(type, record)}</span><span className="key">{ENTITY_META[type].label}</span>{type === 'doc' && <StoreMark doc={record as Doc} className="faint" />}</div>
              <div className="row-meta">
                <span className="hide-narrow">{projects?.find(p => p.id === (record as Linked).projectId)?.name}</span>
                <span className="hide-narrow">{ago(record.deletedAt!)}</span>
                <Button small icon={<RotateCcw size={12} />} onClick={() => act(`${type}.restore`, { id: record.id })}>Restore</Button>
                <IconButton small label={`Delete “${titleOf(type, record)}” forever`} onClick={() => confirmAction(`Delete “${titleOf(type, record)}” forever?`, 'This can’t be undone.', 'Delete forever', () => act('trash.empty', { ids: [record.id] }))}><Trash2 size={13} /></IconButton>
              </div>
            </div>
          ))}
        </div>}</Paged>{ticks.dock}</div>
      ) : <EmptyState art="trash" title="Trash is empty">Deleted things show up here.</EmptyState>}</Ghost>
    </>
  )
}
