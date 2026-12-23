import { useEffect, useState, type ReactNode } from 'react'
import { Section } from '../../app/Shell'
import { FOLDERS_KEY, loadFolders } from '../../core/local/client'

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
export const Part = ({ title, count, alone, children }: { title: string; count?: ReactNode; alone: boolean; children: ReactNode }) =>
  (alone ? <section className="section" aria-label={title}>{children}</section> : <Section title={title} count={count}>{children}</Section>)
