import { useEffect, useState } from 'react'
import { FOLDERS_KEY, loadFolders } from '@devflow/core/local/client'
import { isOn } from '@devflow/core/modules/flags'

/** A project's folder on this computer: undefined while it is looked up, null without one, or while project folders are off. */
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
  if (!projectId || !isOn('local')) return null
  return found?.id === projectId ? found.folder : undefined
}
