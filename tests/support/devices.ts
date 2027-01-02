import { setJournal } from '@devflow/core/actions/registry'
import { useDatabase, type DevFlowDB } from '@devflow/core/database/db'
import { ENTITY_META, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { SETTINGS } from '@devflow/backend/shared/settings'
import { getApiAuth } from '@devflow/backend/api/account'
import { setApiFetch } from '@devflow/backend/api/client'
import { connectHere, notHere, signInHere } from '@devflow/backend/api/connect'
import { journal } from '@devflow/backend/api/outbox'
import { syncOnce } from '@devflow/backend/api/sync'
import { FakeApi } from './fakeApi'
import { client, ctx, db, newDevice } from './helpers'

/* Several devices with one backup, for tests of what they do to each other. Each has its own database; what is done on one is done `on` it. */

export const on = async <T>(d: DevFlowDB, fn: () => Promise<T>): Promise<T> => { useDatabase(d); return fn() }
export const syncNow = () => syncBackup(client())
/** A device that is signed in and has everything the backup has. */
export async function device(): Promise<DevFlowDB> { const made = await newDevice(); await setUpBackup(client()); await syncNow(); return made }
/** Sync in this order. */
export async function meet(...order: DevFlowDB[]) { for (const d of order) await on(d, syncNow) }


/** Where devices meet, for what has to go the same in both. `stored`: grows with everything sent there. */
export interface Kept { device(): Promise<DevFlowDB>; sync(): Promise<unknown>; stored(): number }
export const viaGitHub = (): Kept => ({ device, sync: syncNow, stored: () => ctx.gh.repo('octo/devflow-backup')!.commits.size })
/** Its journal has to be taken away again: `setJournal(null)`. */
export function viaServer(): Kept {
  const api = new FakeApi()
  let sent = 0
  setApiFetch(api.fetch)
  setJournal(journal)
  ;(globalThis as { document?: unknown }).document ??= { documentElement: { dataset: {} } }
  return {
    async device() {
      const made = await newDevice()
      api.codes.set('a@x.io', '1')
      await signInHere('a@x.io', '1')
      await connectHere((await notHere((await getApiAuth())!))[0] ?? null)
      await syncOnce()
      return made
    },
    async sync() { sent += (await syncOnce()).pushed },
    stored: () => sent,
  }
}

/** All that should be the same everywhere: records, files, settings. */
export async function everything(d: DevFlowDB): Promise<Record<string, unknown>> {
  return on(d, async () => {
    const out: Record<string, unknown> = {}
    for (const t of ENTITY_TYPES) for (const r of await db.entityTable(t).toArray()) out[`${ENTITY_META[t].table}/${r.id}`] = JSON.parse(JSON.stringify(r))
    for (const f of await db.files.toArray()) if (await db.docs.get(f.id)) out[`files/${f.id}`] = f.data
    for (const [path, s] of Object.entries(SETTINGS)) out[path] = await s.file()
    out.activity = (await db.activity.toCollection().primaryKeys()).sort()
    return out
  })
}
/** Records in no project that is here: nothing shows them, and nobody could get them back. */
export async function lost(d: DevFlowDB): Promise<string[]> {
  return on(d, async () => {
    const projects = new Map((await db.projects.toArray()).map(p => [p.id, p])), out: string[] = []
    for (const t of ENTITY_TYPES) for (const r of await db.entityTable(t).toArray() as { id: string; projectId?: string | null; deletedAt: string | null }[]) {
      if (!r.projectId || r.deletedAt || t === 'routine' || t === 'habit' || t === 'moneyEntry') continue // to these three a project is only a label
      const p = projects.get(r.projectId)
      if (!p || p.deletedAt) out.push(`${t}/${r.id}: its project is ${p ? 'in Trash' : 'gone'}`)
    }
    return out
  })
}
