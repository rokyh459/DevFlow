import { useLiveQuery } from 'dexie-react-hooks'
import { FileWarning } from 'lucide-react'
import { db, type Conflict } from '@devflow/core/database/db'
import { ENTITY_META, type EntityRecord } from '@devflow/core/model/schemas'
import { ago } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { Button } from '@devflow/ui'
import { SetGroup, SetRow } from '@devflow/ui/SettingRows'
import { resolveConflict } from '@devflow/backend/shared/conflicts'

/** What syncing couldn't decide by itself: fields changed in two places, and what couldn't be taken in or wasn't accepted. */
export function NeedsYou({ refused = 'Files DevFlow couldn’t read', show = 'Show the file' }: { refused?: string; show?: string }) {
  const conflicts = useLiveQuery(() => db.conflicts.toArray(), []) ?? []
  const rejected = useLiveQuery(() => db.rejected.toArray(), []) ?? []
  return (
    <>
      {conflicts.length > 0 && <SetGroup title={<>Changed in two places <span className="count">{conflicts.length}</span></>}>
        <SetRow title="This device’s version is in use" hint="Pick the one to keep." below={<div className="set-stack">{conflicts.map(c => <ConflictCard key={c.id} conflict={c} />)}</div>} />
      </SetGroup>}
      {rejected.length > 0 && <SetGroup title={<>{refused} <span className="count">{rejected.length}</span></>}>
        {rejected.map(r => <SetRow key={r.id} icon={<FileWarning size={16} />} title={<span className="mono">{r.path}</span>} hint={`${ago(r.at)} · ${r.reason}`}
          below={<details className="fold"><summary className="link-btn">{show}</summary><pre>{r.content.slice(0, 4000)}</pre></details>}>
          <Button size="s" variant="ghost" onClick={() => db.rejected.delete(r.id)}>Dismiss</Button>
        </SetRow>)}
      </SetGroup>}
    </>
  )
}

function ConflictCard({ conflict: c }: { conflict: Conflict }) {
  const record = useLiveQuery(() => db.entityTable(c.type).get(c.recordId), [c.recordId]) as EntityRecord | undefined
  const [, run] = useBusy()
  const show = (v: unknown) => (typeof v === 'string' ? v || '(empty)' : JSON.stringify(v, null, 1))
  return (
    <div className="conflict">
      <p><strong>{String((record as Record<string, unknown> | undefined)?.[ENTITY_META[c.type].titleField] ?? ENTITY_META[c.type].label)}</strong> <span className="muted">{c.field}</span></p>
      <div className="conflict-sides">
        <div><span className="muted">This device</span><pre>{show(c.local)}</pre><Button small onClick={() => run(() => resolveConflict(c.id, 'local'))}>Keep this</Button></div>
        <div><span className="muted">The backup</span><pre>{show(c.remote)}</pre><Button small onClick={() => run(() => resolveConflict(c.id, 'remote'))}>Use this</Button></div>
      </div>
    </div>
  )
}
