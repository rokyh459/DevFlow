import React, { useEffect } from 'react'
import { Search as Glass } from 'lucide-react'
import { closeWindow, findWindow, openWindow, WindowPanel } from '../../ui/Windows'

const ID = 'search'
const Search = React.lazy(() => import('./Search').then(m => ({ default: m.Search })))
const field = () => document.querySelector<HTMLInputElement>(`[data-window="${ID}"] [role="combobox"]`)

/** The search, in a window like any other. Asked for again, the one that is open comes forward, ready to type in. */
export function openSearch() {
  const there = !!findWindow(ID)
  openWindow(close => (
    <WindowPanel label="Search" bare width={680} height={600} className="search-win">
      <React.Suspense fallback={null}><Search close={close} /></React.Suspense>
    </WindowPanel>
  ), { id: ID, icon: <Glass size={16} /> })
  if (there) requestAnimationFrame(() => { field()?.focus(); field()?.select() })
}

/** ⌘K opens it, and closes it from its own field; “/” opens it where nothing is being typed. */
export function useSearchKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (field() && document.activeElement === field()) closeWindow(ID)
        else openSearch()
        return
      }
      const typing = (e.composedPath()[0] as HTMLElement).closest?.('input, textarea, select, [contenteditable]')
      if (!typing && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && e.key === '/') { e.preventDefault(); openSearch() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
