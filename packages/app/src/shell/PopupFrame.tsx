import React, { useEffect, useState } from 'react'
import { FolderKanban, House, Maximize2, RefreshCw, ScanSearch } from 'lucide-react'
import { IconButton, PanelIcon } from '@devflow/ui'
import logo from '@devflow/ui/logo/logo-48.png'
import { openInspect } from '@devflow/core/inspect/open'
import { isOn } from '@devflow/core/modules/flags'
import { openPage } from '@devflow/core/pages'
import { syncNow } from '@devflow/kit/workspace/syncNow'
import { useApprovals } from '@devflow/kit/data/hooks'
import { navigate } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { closePopup } from '@devflow/kit/routing/surface'
import { NotificationBell } from './NotificationBell'
import { useBackup } from '../layout/useBackup'
import { useCurrentWorkspace } from '@devflow/kit/workspace/workspace'
import { WorkspaceMark } from '@devflow/kit/workspace/WorkspaceMark'

/*
 * The toolbar popup's header, over the app's pages on the dark frame like the sidebar. The menu button at the left
 * opens the sidebar itself, which lists every page.
 */

/** The whole popup goes: Chrome gives no other way out of it. */
const toTab = async (page: string) => { await openPage(page); closePopup() }

export function PopupHead() {
  usePopupScroll()
  const backup = useBackup()
  const navOpen = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  const waiting = useApprovals().length
  const ws = useCurrentWorkspace()
  const tab = useTabBehind()
  const panel = async () => {
    // A tab that was inspected has a panel of its own: back to DevFlow's.
    if (tab?.id !== undefined) void chrome.sidePanel.setOptions({ tabId: tab.id, path: 'index.html', enabled: true })
    const win = await chrome.windows.getCurrent()
    await chrome.sidePanel.open({ windowId: win.id! })
    closePopup()
  }
  const inspect = () => { if (tab?.id !== undefined) void openInspect(tab.id).then(closePopup) }
  const backUp = async () => {
    if (backup.state === 'attention' || backup.state === 'error') return navigate('settings/backup')
    await syncNow()
  }
  return (
    <header className="p-head">
      <IconButton small label={navOpen ? 'Close the menu' : 'Menu: every page'} tooltipSide="right" className="p-menu" aria-expanded={navOpen} onClick={() => setNav(!navOpen)}>
        <PanelIcon open={navOpen} size={16} />{waiting > 0 && <span className="p-menu-dot" aria-label={`${waiting} waiting for you`} />}
      </IconButton>
      {/* The workspace open here; switching is in the menu, at the top of the sidebar. */}
      <a className="p-brand" href="#/home" onClick={() => setNav(false)}>{ws ? <><WorkspaceMark ws={ws} />{ws.name}</> : <><img src={logo} alt="" />DevFlow</>}</a>
      <span className="page-spacer" />
      <IconButton small label="Home" className="p-home" onClick={() => { setNav(false); navigate('home') }}><House size={14} /></IconButton>
      {isOn('projects') && <IconButton small label="Projects" className="p-projects" onClick={() => { setNav(false); navigate('projects') }}><FolderKanban size={14} /></IconButton>}
      <NotificationBell size={14} onOpen={() => setNav(false)} />
      <IconButton small label={backup.state === 'ok' ? `Sync now · ${backup.text}` : backup.text} className="p-sync" data-state={backup.state} disabled={backup.running} onClick={backUp}><RefreshCw size={14} className={backup.running ? 'spin' : ''} /><span className="p-sync-dot" /></IconButton>
      {/* Over any page, so it is always in its place: the panel says when a page can't be inspected. */}
      {isOn('inspect') && <IconButton small label="Inspect this page" onClick={inspect}><ScanSearch size={14} /></IconButton>}
      <IconButton small label="Open side panel" className="p-side" onClick={panel}><PanelIcon open={false} side="right" size={16} /></IconButton>
      <IconButton small label="Open this page in a tab" tooltipSide="left" onClick={() => toTab(location.hash)}><Maximize2 size={14} /></IconButton>
    </header>
  )
}

/** The tab the popup was opened on. */
function useTabBehind() {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null)
  useEffect(() => { void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null), () => {}) }, [])
  return tab
}

const SCROLL_KEY = 'devflow-popup-scroll'

/**
 * The popup is gone the moment it loses focus, and opens fresh: it comes back on the page it showed (mount.tsx) and,
 * with this, as far down it as it was. Kept as it scrolls; given back once the page has grown long enough to get there,
 * unless the person scrolls first.
 */
export function usePopupScroll() {
  useEffect(() => {
    const el = document.getElementById('main')
    if (!el) return
    let saved: { at: string; top: number } | null = null
    try { saved = JSON.parse(localStorage.getItem(SCROLL_KEY) ?? 'null') } catch { /* unreadable: from the top */ }
    let frame = 0, settled = !saved || saved.at !== location.hash || saved.top < 1
    const until = performance.now() + 4000
    const restore = () => {
      frame = 0
      if (settled || !saved) return
      if (el.scrollHeight - el.clientHeight >= saved.top - 1) { el.scrollTop = saved.top; settled = true; return }
      // Still loading: as far as it goes now, and again next frame.
      el.scrollTop = saved.top
      if (performance.now() < until) frame = requestAnimationFrame(restore)
      else settled = true
    }
    frame = requestAnimationFrame(restore)
    // The person scrolling takes over from the restore.
    const mine = () => { settled = true; if (frame) cancelAnimationFrame(frame); frame = 0 }
    el.addEventListener('wheel', mine, { passive: true })
    el.addEventListener('pointerdown', mine, { passive: true })
    el.addEventListener('keydown', mine)
    el.addEventListener('touchstart', mine, { passive: true })
    let write = 0
    const keep = () => {
      if (!settled || write) return
      write = requestAnimationFrame(() => { write = 0; localStorage.setItem(SCROLL_KEY, JSON.stringify({ at: location.hash, top: Math.round(el.scrollTop) })) })
    }
    el.addEventListener('scroll', keep, { passive: true })
    // Another page starts at its top, and that's where it is kept.
    const moved = () => { settled = true; localStorage.setItem(SCROLL_KEY, JSON.stringify({ at: location.hash, top: 0 })) }
    window.addEventListener('hashchange', moved)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      if (write) cancelAnimationFrame(write)
      el.removeEventListener('wheel', mine); el.removeEventListener('pointerdown', mine); el.removeEventListener('keydown', mine); el.removeEventListener('touchstart', mine)
      el.removeEventListener('scroll', keep); window.removeEventListener('hashchange', moved)
    }
  }, [])
}
