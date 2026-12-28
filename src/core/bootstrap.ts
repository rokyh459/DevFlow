import './actions/entities'
import './actions/sources'
import './actions/work'
import './actions/importData'
import './github/automation'
import './notify/actions'
import './actions/routine'
import './actions/timer'
import './actions/planDay'
import './actions/journal'
import './actions/autoHabits'
import './actions/skills'
import './actions/shortcuts'
import { db } from '../database/db'
import { activeWorkspaceId } from './workspace/registry'
import { startIn } from './workspace/scope'

let ready: Promise<void> | null = null
let entered: Promise<string> | null = null

/** Pages: work in the active workspace. Before anything reads the database or a per-workspace key. */
export const enterActiveWorkspace = () => (entered ??= activeWorkspaceId().then(id => { startIn(id); return id }))

/** Open the active workspace's database and register every action. The old version's token is dropped: nothing uses it any more. */
export function bootstrap() {
  ready ??= (async () => {
    await enterActiveWorkspace()
    await db.open()
    if (typeof chrome !== 'undefined' && chrome.storage?.local) await chrome.storage.local.remove(['devflow_github', 'devflow_active_workspace'])
  })()
  return ready
}
