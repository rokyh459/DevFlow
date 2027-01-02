import { db, type BackupConfig } from '@devflow/core/database/db'
import type { GitHub } from '@devflow/core/github/client'
import { NonFastForwardError, type FileWrite, type Head } from '@devflow/core/github/types'
import { github } from '@devflow/core/github/token'
import { logEvent } from '@devflow/core/log/log'
import { nowIso } from '@devflow/core/model/ids'
import { getAuth } from '@devflow/core/session'
import { deleteWorkspace, emptyWorkspace, getWorkspace, listWorkspaces } from '@devflow/core/workspace/registry'
import { accountChanged } from '../account'
import { readMeta, type BackupMeta } from './findBackups'
import { localFiles } from './localFiles'
import { syncState } from './schedule'

/*
 * A workspace deleted on every computer. The one it is deleted on empties the backup and leaves a mark in devflow.json;
 * each other one finds that at its next backup, and deletes it too. What was in it stays in the repo's history.
 */
type Deleted = NonNullable<BackupMeta['deleted']>
const README = '# DevFlow backup\n\nThis workspace was deleted on every computer. What was in it is in the history of this repo. DevFlow doesn’t use the repo any more.\n'
const TRIES = 4

async function empty(gh: GitHub, config: BackupConfig, head: Head, meta: BackupMeta) {
  const keep: FileWrite[] = [{ path: 'devflow.json', content: `${JSON.stringify(meta, null, 2)}\n` }, { path: 'README.md', content: README }]
  const rest = (await gh.getTree(config, head.treeSha)).filter(e => !keep.some(k => k.path === e.path))
  await gh.commit(config, config.branch, head, [...keep, ...rest.map(e => ({ path: e.path, content: null }))], 'Deleted this workspace on every computer')
}

/** `next`: the empty workspace that takes its place on all of them, so that they stay in step. Without it, it is only gone. */
export async function markDeleted(next?: string, client?: GitHub): Promise<void> {
  const config = await db.backup.get('backup'), auth = await getAuth()
  if (!config || !auth) throw new Error('This workspace isn’t backed up, so your other devices can’t be told.')
  const place = `${config.owner}/${config.repo}`
  if (accountChanged(config, auth.login)) throw new Error(`Its backup is on @${config.account ?? config.owner}. Sign in with that account first.`)
  const gh = client ?? await github(), info = await gh.getRepo(config)
  if (!info?.canPush) throw new Error(`Your other devices can’t be told: ${place} is gone, or @${auth.login} can’t write to it.`)
  for (let n = 1; ; n++) {
    const head = await gh.getHead(config, config.branch)
    if (!head) return // nothing was ever sent, so no other device has it
    const meta = await readMeta(gh, place, config.branch)
    if (!meta) throw new Error(`${place} doesn’t look like a DevFlow backup any more, so nothing was deleted.`)
    if (meta.deleted) return
    try { return await empty(gh, config, head, { ...meta, deleted: { at: nowIso(), ...(next ? { next } : {}) } }) } catch (e) {
      if (!(e instanceof NonFastForwardError) || n === TRIES) throw e
    }
  }
}

/** Ends a backup run: there is nothing to back up any more. */
export class DeletedElsewhere extends Error {
  constructor(readonly next?: string) { super('This workspace was deleted on another computer.') }
}

/** Asked when the repo changed. What was made here and never sent goes in the repo's history first, or no one could get it back. */
export async function stopIfDeleted(gh: GitHub, config: BackupConfig, head: Head) {
  const meta = await readMeta(gh, `${config.owner}/${config.repo}`, config.branch), deleted: Deleted | undefined = meta?.deleted
  if (!meta || !deleted) return
  if ((await syncState()).waiting) {
    // The mark stays in place all the while.
    const files = [...await localFiles()].filter(([, f]) => f.kind !== 'generated').map(([path, f]) => ({ path, content: f.content, binary: f.binary }))
    if (files.length) await empty(gh, config, await gh.commit(config, config.branch, head, files, 'Changes from a computer that had not sent them yet'), meta)
  }
  throw new DeletedElsewhere(deleted.next)
}

/** After the run has ended: the workspace goes from this computer. The only one here is emptied instead. */
export async function leave(id: string, next?: string) {
  const ws = await getWorkspace(id)
  if (!ws) return
  if (next || (await listWorkspaces()).length === 1) await emptyWorkspace(id, next)
  else await deleteWorkspace(id)
  const now = next ?? (await listWorkspaces())[0].id
  await logEvent({ kind: 'app', text: `${ws.name} was deleted on another computer, and here too`, workspace: now })
}
