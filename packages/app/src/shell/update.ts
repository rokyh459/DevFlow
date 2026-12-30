import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { setLocal } from '@devflow/core/session'
import { REOPEN_KEY } from '@devflow/core/reopen'

/*
 * A new build of DevFlow replaces its files on the disk. Refreshing the page shows the new screens at once, but the
 * part in the background (backups, agents, reminders) goes on as the old version until the extension itself restarts.
 */

/** The version on the disk when it isn't the one Chrome is running, else null. Looked up again whenever the page is come back to. */
export function useUpdate(): { from: string; to: string } | null {
  const [update, setUpdate] = useState<{ from: string; to: string } | null>(null)
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) return
    const look = async () => {
      if (document.visibilityState !== 'visible') return
      const from = chrome.runtime.getManifest().version
      const disk = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then(r => r.json()).catch(() => null) as { version?: string } | null
      setUpdate(disk?.version && disk.version !== from ? { from, to: disk.version } : null)
    }
    void look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  return update
}

/**
 * The website, when a part of the app wasn't there (apps/web/web/renew.ts). `coming`: the page is about to start again.
 * `again` does that when the person asks: the part itself can't be asked for twice. Null everywhere else.
 */
export const useRenewal = create<{ coming: boolean; again: (() => void) | null }>(() => ({ coming: false, again: null }))

/** Restart the extension. Chrome closes its pages with it: the new version opens this one again. */
export async function restart() {
  await setLocal(REOPEN_KEY, location.hash)
  // Leaving the page saves what was just typed in a doc.
  location.hash = '#/home'
  await new Promise(r => setTimeout(r, 1200))
  chrome.runtime.reload()
}
