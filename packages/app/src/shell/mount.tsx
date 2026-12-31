import React from 'react'
import ReactDOM from 'react-dom/client'
import { GlassScroll } from 'glass-scroll'
import { applyPalette, applyTheme, useUi } from '@devflow/kit/data/state'
import { App } from './App'
import { Crash } from './Crash'
import { AutoTooltips, SlideRows, Windows, restoreWindows } from '@devflow/ui'
import { saveSnapshotOnLeave } from '@devflow/kit/routing/snapshot'
import { keepPopupDrafts } from '@devflow/kit/forms/popupDrafts'
import { syncOnLeave } from '@devflow/kit/workspace/syncNow'
import { SURFACE, inTab, type Surface } from '@devflow/kit/routing/surface'
import { loadActions, loadActionsWith } from '@devflow/core/actions/registry'
import { enterActiveWorkspace } from '@devflow/backend/bootstrap'
import { watchProblems } from '@devflow/core/log/log'
import { setPageDraw } from '@devflow/core/drawing/offscreen'
import { windowCode } from './windowCode'
import { registerModules } from '@devflow/kit/registry/registry'
import { SEARCH } from '@devflow/kit/registry/search'
import { PARTS } from '@devflow/modules/system/ui'
import { openSearch, toggleSearch } from '../pages/search/open'
import { screens } from '../backend'
import { addWorkspaceWith, followWorkspaceSwitch } from '@devflow/kit/workspace/workspace'

const ROUTE_KEY = 'devflow-popup-route'

/**
 * One app on every surface: the full tab (and the side panel, which loads the same page), the toolbar popup and the phone.
 * The popup has no saved windows (it is gone the moment it loses focus); it starts where it was left, painted from
 * its own snapshot, and puts back what was being typed.
 */
export function mountApp(surface: Surface) {
  watchProblems()
  // Before anything that reads what modules give: the windows that come back, the pages, the commands.
  registerModules(PARTS)
  SEARCH.current = { open: openSearch, toggle: toggleSearch }
  // Pages draw diagrams themselves; the service worker asks the offscreen document.
  setPageDraw((text, svg) => import('@devflow/core/drawing/draw').then(m => m.draw(text, svg)))
  // Making a change needs every action; reading a page needs none. They come at the first change, or once the page is idle.
  loadActionsWith(() => import('@devflow/modules/system/actions'))
  addWorkspaceWith(screens.addWorkspace)
  document.documentElement.dataset.surface = surface
  SURFACE.current = surface
  applyTheme(useUi.getState().theme)
  applyPalette(useUi.getState().palette)
  syncOnLeave()
  let windows: Promise<void> | undefined
  if (surface === 'popup') {
    // Chrome opens the popup without an address: back to the page it showed last.
    if (!location.hash.replace(/^#\/?/, '')) location.replace(localStorage.getItem(ROUTE_KEY) ?? '#/home')
    // Kept from the start too: opened at an address, there's no hashchange until it moves.
    localStorage.setItem(ROUTE_KEY, location.hash)
    window.addEventListener('hashchange', () => localStorage.setItem(ROUTE_KEY, location.hash))
    // Opens on the page as it was left (packages/app/public/snapshot.js), while the app reads what's new underneath.
    saveSnapshotOnLeave(true)
    // What was being typed when it closed is put back where it was (popupDrafts.ts).
    keepPopupDrafts()
    // A file picker takes the focus and Chrome closes the popup under it: every one, wherever it is, opens the page in a tab
    // instead. Pasting and dropping files still work here.
    document.addEventListener('click', e => {
      if (!(e.target instanceof HTMLInputElement) || e.target.type !== 'file') return
      e.preventDefault()
      void inTab()
    }, true)
  } else {
    saveSnapshotOnLeave()
    // The windows open last time, before the first render: the address then opens its own over them.
    windows = restoreWindows(windowCode())
  }
  // Everything below reads the active workspace's database and sign-ins; a switch to another one reloads every page.
  void Promise.all([enterActiveWorkspace(), windows]).then(() => { followWorkspaceSwitch(); render(); whenIdle(() => void loadActions()?.catch(() => {})) })
}

/** After the page is up. Not every web view of the desktop app has requestIdleCallback. */
const whenIdle = (run: () => void) => setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 5000 }) : run()), 1500)

function render() {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <Crash place="" whole><App /></Crash>
      {/* Above every page, so a window stays open while the person moves around. */}
      <Windows />
      {/* Native titles and text cut off at its edge show on the same tooltip chip as <Tooltip>. */}
      <AutoTooltips />
      {/* Rows of tabs, filters and the like slide by dragging when they don't fit. */}
      <SlideRows />
      {/* Every scrollbar: glass overlays on ScrollAreas, the same look on any other scrolling element. Not in the popup:
          watching every element there costs more than it gives; its scroll areas have their own. */}
      {SURFACE.current === 'tab' && <GlassScroll scope="all" colorScheme="auto" />}
    </React.StrictMode>,
  )
}

