import { folderName, linkFolder, local } from '@devflow/core/local/client'
import type { Project, Task } from '@devflow/core/model/schemas'
import { act } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'

const say = (text: string) => useUi.getState().toast({ text })
export const failed = (e: unknown) => { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }

/** The editor and terminal picked last, remembered in this browser. */
const appKey = (kind: 'editor' | 'terminal') => `devflow:local-${kind}`
export const chosenApp = (kind: 'editor' | 'terminal') => localStorage.getItem(appKey(kind)) ?? undefined

export async function openIn(folder: string, kind: 'editor' | 'terminal', { app, at, file }: { app?: string; at?: string; file?: string } = {}) {
  try {
    const had = app ?? chosenApp(kind)
    // The one picked before may be gone from this computer: then the first there is.
    const r = await local.open(folder, kind, had, at, file).catch(e => { if (app || !had) throw e; localStorage.removeItem(appKey(kind)); return local.open(folder, kind, undefined, at, file) })
    if (app) localStorage.setItem(appKey(kind), app)
    say(`Opened ${folderName(file ?? at ?? folder)} in ${r.name}`)
  } catch (e) { failed(e) }
}

/** The project is made by now: a folder that can't be linked is said, and chosen again in its Folder tab. */
export async function linkNew(project: Project, path: string) {
  try { await linkFolder(project.id, path) } catch (e) { failed(new Error(`The folder isn’t linked. ${(e as Error).message}`)) }
}

/** Work begins with its branch, on GitHub or here: the same as what a branch there does to a task. */
const begin = async (task: Task) => { if (task.status === 'Backlog' || task.status === 'Todo') await act('task.update', { id: task.id, status: 'In Progress' }, { quiet: true }) }

export async function branchInFolder(folder: string, name: string, task: Task) {
  try {
    const r = await local.branch(folder, name)
    await begin(task)
    say(r.made ? `Made ${r.branch} in ${folderName(folder)}` : `${folderName(folder)} is on ${r.branch}`)
  } catch (e) { failed(e) }
}
export async function worktreeInFolder(folder: string, name: string, task: Task) {
  try {
    const r = await local.worktree(folder, name)
    await begin(task)
    useUi.getState().toast({ text: r.made ? `Made ${folderName(r.path)}, on its own branch` : `${folderName(r.path)} has this branch already`, action: { label: 'Open in editor', run: () => openIn(folder, 'editor', { at: r.path }) } })
  } catch (e) { failed(e) }
}
