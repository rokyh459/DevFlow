import { useEffect, useState, type ReactNode } from 'react'
import { Section } from '../../app/Shell'
import { FOLDERS_KEY, loadFolders, type LocalService, type ScriptRun } from '../../core/local/client'
import type { Tone } from '../../ui'

/** A project's folder on this computer: undefined while it is looked up, null without one. */
export function useFolder(projectId: string | null | undefined): string | null | undefined {
  const [found, setFound] = useState<{ id: string; folder: string | null }>()
  useEffect(() => {
    if (!projectId) return
    let here = true
    const read = () => void loadFolders().then(all => { if (here) setFound({ id: projectId, folder: all[projectId] ?? null }) })
    read()
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => { here = false }
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && changes[FOLDERS_KEY]) read() }
    chrome.storage.onChanged.addListener(listen)
    return () => { here = false; chrome.storage.onChanged.removeListener(listen) }
  }, [projectId])
  if (!projectId) return null
  return found?.id === projectId ? found.folder : undefined
}

/** A part of a view. The only one there is has no heading: the view's own button says it. */
export const Part = ({ title, count, alone, actions, children }: { title: string; count?: ReactNode; alone: boolean; actions?: ReactNode; children: ReactNode }) =>
  (alone ? <section className="section" aria-label={title}>{children}</section> : <Section title={title} count={count} actions={actions}>{children}</Section>)

export interface State { text: string; tone: Tone }
/** How a script or a container is, in the same words in the list and in its log. An older helper doesn't say how it ended. */
export function runState(run: Pick<ScriptRun, 'running'> & Partial<ScriptRun> | null): State | null {
  if (!run) return null
  if (run.running) return { text: 'Running', tone: 'green' }
  if (run.code === undefined || run.stopped || run.lost) return { text: 'Stopped', tone: undefined }
  return run.code === 0 ? { text: 'Done', tone: undefined } : { text: run.code === null ? 'Failed' : `Failed (${run.code})`, tone: 'red' }
}
export function containerState(c: Pick<LocalService, 'running'> & Partial<LocalService>): State {
  if (!c.running) return { text: c.code ? `Stopped (${c.code})` : 'Stopped', tone: undefined }
  return c.health === 'unhealthy' ? { text: 'Unhealthy', tone: 'red' } : c.health === 'starting' ? { text: 'Starting', tone: 'amber' } : { text: 'Running', tone: 'green' }
}
