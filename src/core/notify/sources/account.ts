import { getKV } from '../../../database/db'
import { getSharedKV, setSharedKV } from '../../../database/shared'
import { currentWorkspace, DEFAULT_WORKSPACE } from '../../workspace/scope'

/*
 * Where a poller of an account (the GitHub inbox, Gmail, Drive, Calendar) stopped. Kept once per account, not per
 * workspace: two workspaces on one account are told once. The first workspace's place from before workspaces is
 * taken over, so nothing is told twice after the update.
 */
export async function readAccountState<T>(key: string, account: string, fallback: T): Promise<T> {
  const found = await getSharedKV<T | undefined>(`${key}:${account}`, undefined)
  if (found !== undefined) return found
  return currentWorkspace() === DEFAULT_WORKSPACE ? getKV<T>(key, fallback) : fallback
}
export const writeAccountState = (key: string, account: string, value: unknown) => setSharedKV(`${key}:${account}`, value)
