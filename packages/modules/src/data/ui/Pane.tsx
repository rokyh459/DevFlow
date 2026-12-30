import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { File } from 'lucide-react'
import { Ghost, ScrollArea, TableBar, cx } from '@devflow/ui'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'

/** What Shell.tsx measured before this was there. */
const underHead = (el: HTMLElement | null) => { const at = document.getElementById('main')?.parentElement?.style.getPropertyValue('--head'); if (el && at) el.style.setProperty('--head', at) }

/** While a part of the page that is loaded on its own arrives. */
export const Later = ({ children }: { children: React.ReactNode }) => <React.Suspense fallback={<BlockGhost />}>{children}</React.Suspense>
/** Where something large is about to be: the diagram, the SQL editor. */
export function BlockGhost() {
  useHoldSnapshot(true)
  return <Ghost><div className="db-block"><i /><i /><i /><i /><i /><i /></div></Ghost>
}
const WIDTHS = [11, 7, 14, 9, 12, 6, 10, 13]
/** Items of a tree still being read, each as tall and as far in as a real one. */
export const TreeGhost = ({ rows = 6, icon = true, className = 'dbx-list' }: { rows?: number; icon?: boolean; className?: string }) => (
  <ul className={className}>{Array.from({ length: rows }, (_, i) => <li key={i}><span className="dbx-item">{icon && <File size={14} />}<span className="dbx-name">{'n'.repeat(WIDTHS[i % WIDTHS.length])}</span></span></li>)}</ul>
)
/** A last thing in a tree's list: brings what is open into view once it is there. */
export function Reveal({ at }: { at?: string | null }) {
  const here = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const box = here.current?.closest<HTMLElement>('.scroll-area-inner'), item = box?.querySelector<HTMLElement>('[aria-current]')
    if (!box || !item) return
    const a = box.getBoundingClientRect(), b = item.getBoundingClientRect()
    if (b.top < a.top || b.bottom > a.bottom) box.scrollTop += b.top - a.top - a.height / 3
  }, [at])
  return <span ref={here} hidden />
}

const SetBar = createContext<(el: HTMLElement | null) => void>(() => {})
/** What is open in a server's page: a PaneHead and what it heads. A table in it puts its tools in that head, so there is one bar. */
export function Pane({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  return <SetBar.Provider value={setBar}><TableBar.Provider value={bar}><div className={cx('dbx-pane', className)} {...rest}>{children}</div></TableBar.Provider></SetBar.Provider>
}

/** Its name and the ways to look at it, then the tools of what is shown and what can be done with it. Goes in a Pane. */
export function PaneHead({ icon, title, sub, views, actions }: { icon: React.ReactNode; title: string; sub?: React.ReactNode; views?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="dbx-head">
      <span className="dbx-head-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      {sub && <span className="dbx-head-sub">{sub}</span>}
      <div className="dbx-head-tools" ref={useContext(SetBar)} />
      {views && <div className="dbx-head-views">{views}</div>}
      {actions}
    </header>
  )
}

/** What a server holds, beside what is open: the search stays, the list scrolls under it. */
export function Tree({ label, head, foot, children }: { label: string; head: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <nav className="dbx-tree" aria-label={label} data-under-head ref={underHead}>
      <div className="dbx-tree-head">{head}</div>
      <ScrollArea className="dbx-tree-list" focusable={false}>{children}</ScrollArea>
      {foot && <div className="dbx-tree-foot">{foot}</div>}
    </nav>
  )
}
