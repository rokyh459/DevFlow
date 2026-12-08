import './actions/entities'
import './actions/backup'
import { db } from '../database/db'
import { migrateLegacy } from '../database/migrateLegacy'
import { execute } from './actions/registry'
import { getActiveWorkspaceId } from './session'

let ready: Promise<string> | null = null

/** Open the database, migrate v0.1 data once, and make sure a workspace exists. Returns the active workspace id. */
export function bootstrap() {
  ready ??= (async () => {
    await db.open()
    await migrateLegacy()
    if (!(await db.workspaces.count())) {
      await execute('workspace.create', { name: 'Personal', description: 'Personal development workspace' }, { via: 'system' })
    }
    return getActiveWorkspaceId()
  })()
  return ready
}

export const resetBootstrap = () => { ready = null }
