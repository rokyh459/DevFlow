import React from 'react'
import ReactDOM from 'react-dom/client'
import './ui/ui.css'
import './ui/table.css'
import './app/shell.css'
import './app/features.css'
import { applyTheme, useUi } from './app/state'
import { GlassScroll } from 'glass-scroll'
import { App } from './app/App'
import { AutoTooltips, SlideRows, Windows, restoreWindows } from './ui'
import { saveSnapshotOnLeave } from './app/snapshot'

applyTheme(useUi.getState().theme)
saveSnapshotOnLeave()
// The windows open last time, before the first render: the address then opens its own over them.
restoreWindows()
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    {/* Above every page, so a window stays open while the person moves around. */}
    <Windows />
    {/* Native titles and text cut off at its edge show on the same tooltip chip as <Tooltip>. */}
    <AutoTooltips />
    {/* Rows of tabs, filters and the like slide by dragging when they don't fit. */}
    <SlideRows />
    {/* Every scrollbar: glass overlays on ScrollAreas, the same look on any other scrolling element. */}
    <GlassScroll scope="all" colorScheme="auto" />
  </React.StrictMode>,
)
