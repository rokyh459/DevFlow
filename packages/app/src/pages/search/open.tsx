import React from 'react'
import { Search as Glass } from 'lucide-react'
import { closeWindow, findWindow, openWindow } from '@devflow/ui/windows/store'
import { WindowPanel } from '@devflow/ui/windows/form'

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

/** Opens it, or closes it when the keys are pressed again in its own field. */
export function toggleSearch() {
  if (field() && document.activeElement === field()) closeWindow(ID)
  else openSearch()
}
