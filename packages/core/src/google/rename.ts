import { calendarRename, driveUpdate, labelRename, mailLabels } from './api'
import { getGoogle } from './auth'
import { googleIds } from './ids'
import { spaceOf } from './space'
import { currentWorkspace, DEFAULT_WORKSPACE } from '../workspace/scope'

/**
 * The workspace was renamed: its calendar, folder and labels in Google follow, as a courtesy. They are found by their
 * ids and marks, so one that Google refuses to rename still works. The first workspace keeps "DevFlow" whatever its name.
 */
export async function followWorkspaceName(oldName: string, newName: string) {
  const ws = currentWorkspace()
  const account = await getGoogle()
  if (ws === DEFAULT_WORKSPACE || !account) return
  const before = spaceOf(ws, oldName), after = spaceOf(ws, newName)
  if (before.labelRoot === after.labelRoot) return
  const ids = await googleIds()
  const has = (s: string) => account.services.includes(s as never)
  if (ids.calendar && has('calendar')) await calendarRename(ids.calendar, after.calendar).catch(() => {})
  const folder = ids.folders?.['']
  if (folder && (has('drive') || has('docs'))) await driveUpdate(has('drive') ? 'drive' : 'docs', folder, { name: after.folder }).catch(() => {})
  if (has('gmail')) {
    for (const l of await mailLabels().catch(() => [])) {
      if (l.name === before.labelRoot || l.name.startsWith(`${before.labelRoot}/`)) await labelRename(l.id, after.labelRoot + l.name.slice(before.labelRoot.length)).catch(() => {})
    }
  }
}
