import './actions/entities'
import './actions/work'
import './github/automation'
import './docs/load'
import { db } from '../database/db'

let ready: Promise<void> | null = null

/** Open the database and register every action. The old version's token is dropped: nothing uses it any more. */
export function bootstrap() {
  ready ??= (async () => {
    await db.open()
    if (typeof chrome !== 'undefined' && chrome.storage?.local) await chrome.storage.local.remove(['devflow_github', 'devflow_active_workspace'])
  })()
  return ready
}
