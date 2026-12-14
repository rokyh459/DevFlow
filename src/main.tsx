import React from 'react'
import ReactDOM from 'react-dom/client'
import './ui/ui.css'
import './ui/table.css'
import './app/shell.css'
import './app/features.css'
import { applyTheme, useUi } from './app/state'
import { GlassScroll } from 'glass-scroll'
import { App } from './app/App'
import { saveSnapshotOnLeave } from './app/snapshot'

applyTheme(useUi.getState().theme)
saveSnapshotOnLeave()
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    {/* Every scrollbar: glass overlays on ScrollAreas, the same look on any other scrolling element. */}
    <GlassScroll scope="all" colorScheme="auto" />
  </React.StrictMode>,
)
