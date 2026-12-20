import { currentWorkspace, DEFAULT_WORKSPACE } from '../workspace/scope'
import { getWorkspace } from '../workspace/registry'

/*
 * What DevFlow makes in Google is each workspace's own, so two workspaces on one Google account never take each
 * other's: the first workspace keeps the names it had before workspaces ("DevFlow" calendar, DevFlow folder and
 * labels); another gets "DevFlow · Work", a "Work" folder inside DevFlow's folder, and "DevFlow/Work/<project>" labels.
 * Calendars and folders are found by their marks, not their names, so renaming a workspace only renames them.
 */

export interface GoogleSpace {
  workspace: string
  /** The calendar for due dates. */
  calendar: string
  /** Put at the end of that calendar's description: how it is told apart from another workspace's. */
  tag: string
  /** Labels are `<labelRoot>/<project>`. */
  labelRoot: string
  /** The workspace's folder in Drive. */
  folder: string
  /** The marks on that folder and on its projects' folders. */
  rootMark: string
  markPrefix: string
}

/** Gmail nests labels at "/", so a slash in a name would make a level of its own. */
export const cleanName = (name: string) => name.replace(/\//g, '∕').trim()

export function spaceOf(workspace: string, name: string): GoogleSpace {
  if (workspace === DEFAULT_WORKSPACE) return { workspace, calendar: 'DevFlow', tag: '', labelRoot: 'DevFlow', folder: 'DevFlow', rootMark: 'root', markPrefix: '' }
  const clean = cleanName(name) || 'Workspace'
  return { workspace, calendar: `DevFlow · ${clean}`, tag: ` (Workspace ${workspace})`, labelRoot: `DevFlow/${clean}`, folder: clean, rootMark: `ws:${workspace}`, markPrefix: `${workspace}/` }
}

/** The names of the workspace being worked in. */
export async function googleSpace(): Promise<GoogleSpace> {
  const id = currentWorkspace()
  return spaceOf(id, id === DEFAULT_WORKSPACE ? '' : (await getWorkspace(id))?.name ?? 'Workspace')
}
