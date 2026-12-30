import { db } from '@devflow/core/database/db'
import { GitHub } from '@devflow/core/github/client'
import { splitRepo } from '@devflow/core/github/types'
import { github } from '@devflow/core/github/token'
import { getAuth } from '@devflow/core/session'
import { pickedRepo } from './findBackups'

/** Point this workspace's backup at a repo and branch. Anything else than before starts from that branch's files. */
export async function saveBackup(fullName: string, branch: string, found: 'new' | 'existing') {
  const account = (await getAuth())?.login ?? null
  await db.transaction('rw', db.backup, db.syncBase, async () => {
    const current = await db.backup.get('backup')
    // A new repo can have the name of one that was deleted: what was agreed with that one is gone with it.
    if (found === 'existing' && current && `${current.owner}/${current.repo}`.toLowerCase() === fullName.toLowerCase() && current.branch === branch) {
      await db.backup.update('backup', { account, lastError: null, paused: null })
      return
    }
    await db.syncBase.clear()
    await db.backup.put({ id: 'backup', ...splitRepo(fullName), branch, account, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
  })
}

/** Another account is signed in, and the backup stays where it is: that account can write to it too. */
export async function keepBackup(client?: GitHub) {
  const config = await db.backup.get('backup')
  if (!config) throw new Error('The backup isn’t set up yet.')
  const info = await pickedRepo(client ?? await github(), `${config.owner}/${config.repo}`)
  await saveBackup(`${config.owner}/${config.repo}`, config.branch, 'existing')
  return info.fullName
}
/** Can the signed-in account go on with the backup where it is? */
export const canKeepBackup = async (client?: GitHub) => {
  const config = await db.backup.get('backup')
  const info = config && await (client ?? await github()).getRepo(config)
  return !!info && info.canPush && info.private
}
