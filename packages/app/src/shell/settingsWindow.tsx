import React, { Suspense, useEffect, useLayoutEffect, useRef } from 'react'
import { Settings } from 'lucide-react'
import { hasDraft, closeWindow, findWindow, minimizeWindow, openWindow, restoreWindow, useWindows } from '@devflow/ui/windows/store'
import { WindowPanel } from '@devflow/ui/windows/form'
import { useMedia } from '@devflow/kit/data/hooks'
import { dropParams, href, openSettings, settingsFloat, WINDOW_ROOM, type Route } from '@devflow/kit/routing/router'
import { settingsIn } from '@devflow/kit/settings/place'
import { SETTINGS_HEIGHT } from './settingsHeight'

const ID = 'settings'
const InWindow = React.lazy(() => import('../pages/settings/InWindow').then(m => ({ default: m.InWindow })))
const content = <Suspense fallback={<WindowPanel label="Settings" className="set-window" bare width={960} height={SETTINGS_HEIGHT}>{null}</WindowPanel>}><InWindow /></Suspense>

/** Settings over any page: `?settings=<place>`. The address opens it, and closing it takes it out again. */
export function useSettingsWindow(route: Route) {
  const place = route.params.get('settings'), room = useMedia(WINDOW_ROOM)
  const open = useWindows(s => s.list.some(w => w.id === ID && !w.minimized && !w.closing)), was = useRef(place)
  useLayoutEffect(() => {
    const before = was.current
    was.current = place
    if (place && !settingsFloat()) { closeWindow(ID); location.replace(href(`settings/${place}`)) }
    else if (place) openWindow(content, { id: ID, icon: <Settings size={16} /> })
    else if (before && findWindow(ID)?.minimized === false) { if (hasDraft(ID)) minimizeWindow(ID); else closeWindow(ID) }
  }, [place, room])
  useEffect(() => { if (place && settingsFloat() && findWindow(ID)?.minimized !== false) dropParams(['settings']) }, [open])

  // Signed out: it doesn't stay over the sign-in page. The address still has it for whoever signs in.
  useEffect(() => () => closeWindow(ID), [])

  // Every link to Settings opens it here, whatever page or window it is in. A new tab gets the address as it is.
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !settingsFloat()) return
      const to = e.composedPath().find((x): x is HTMLAnchorElement => x instanceof HTMLAnchorElement)?.getAttribute('href'), at = to?.startsWith('#') ? settingsIn(to) : null
      if (!at) return
      e.preventDefault()
      openSettings(at)
      if (findWindow(ID)) restoreWindow(ID)
    }
    window.addEventListener('click', on)
    return () => window.removeEventListener('click', on)
  }, [])
}
