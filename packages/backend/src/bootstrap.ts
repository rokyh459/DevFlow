import { loadFlags } from '@devflow/core/modules/flags'
import { db } from '@devflow/core/database/db'
import { activeWorkspaceId } from '@devflow/core/workspace/registry'
import { backend } from '.'
import { setJournal } from '@devflow/core/actions/registry'
import { setWho } from '@devflow/core/session'
import { startIn } from '@devflow/core/workspace/scope'

let ready: Promise<void> | null = null
let entered: Promise<string> | null = null
setWho(() => backend.account())
setJournal(backend.journal ?? null)

/** Pages: work in the active workspace. Before anything reads the database or a per-workspace key. */
export const enterActiveWorkspace = () => (entered ??= activeWorkspaceId().then(id => { startIn(id); return id }))

/** Open the active workspace's database. The actions come with modules/system/actions.ts. The old version's token is dropped: nothing uses it any more. */
export function bootstrap() {
  ready ??= (async () => {
    await enterActiveWorkspace()
    await db.open()
    await loadFlags()
    if (typeof chrome !== 'undefined' && chrome.storage?.local) await chrome.storage.local.remove(['devflow_github', 'devflow_active_workspace'])
  })()
  return ready
}
