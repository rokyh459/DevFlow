import { ActionError } from '../actions/registry'
import { listWorkspaces } from '../workspace/registry'
import { databaseOf } from '../workspace/scope'

const names = async () => new Set((await Promise.all((await listWorkspaces()).map(async w => {
  const b = await databaseOf(w.id).backup.get('backup')
  return b ? [`${b.owner}/${b.repo}`.toLowerCase()] : []
}))).flat())

/** The repos with this person's backups aren't for agents: they hold every workspace, and the encrypted passwords. DevFlow's own tools give the rest. */
export async function notBackup(repo: string) {
  if ((await names()).has(repo.toLowerCase())) throw new ActionError('That repo is a DevFlow backup. Use DevFlow’s other tools for what is in it.', 'not_found')
}
export async function withoutBackups<T extends { repo?: string }>(items: T[]): Promise<T[]> {
  const kept = await names()
  return items.filter(i => !i.repo || !kept.has(i.repo.toLowerCase()))
}
