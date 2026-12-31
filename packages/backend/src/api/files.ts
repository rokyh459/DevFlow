import { bytesToBase64 } from '@devflow/core/b64'
import { db, type Outbox } from '@devflow/core/database/db'
import { keepBoth } from '../shared/keepBoth'
import type { Api } from './client'
import { fileSchema, type Pulled } from './contract'
import { keyOf, mark } from './outbox'

/* The contents of attached files, from the server. */

const FILES_AT_ONCE = 4
/** Fetched before anything is written, as a transaction can't wait for the network. */
export async function contents(client: Api, workspace: string, changes: Pulled[]) {
  const wanted = changes.filter(c => c.type === 'file' && fileSchema.safeParse(c.record).success), out = new Map<string, string>()
  const known = await db.syncBase.bulkGet(wanted.map(c => keyOf('file', c.recordId)))
  const missing = wanted.filter((c, i) => known[i]?.sha !== c.rev)
  for (let i = 0; i < missing.length; i += FILES_AT_ONCE) {
    await Promise.all(missing.slice(i, i + FILES_AT_ONCE).map(async c => { out.set(c.recordId, bytesToBase64(await client.getFile(workspace, c.recordId))) }))
  }
  return out
}

/** Puts it in. False when what is here is to be sent instead. Changed here too: that goes on as a file of its own. */
export async function takeFile(id: string, data: string, waiting: Outbox | undefined, touched: Set<string>) {
  if (waiting) {
    const here = (await db.files.get(id))?.data
    if (here === undefined || here === data) return false
    const copy = await keepBoth(id, here)
    if (!copy) return false
    await mark([keyOf('doc', copy), keyOf('file', copy)])
    await db.outbox.delete(waiting.key)
    touched.add('docs')
  }
  await db.files.put({ id, data })
  return true
}
