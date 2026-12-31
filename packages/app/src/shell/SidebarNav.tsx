import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { IconButton, Tooltip } from '@devflow/ui'
import { newProject } from '@devflow/kit/forms/create'
import { PROJECTS_GROUP, PROJECTS_SHOWN } from '@devflow/kit/routing/navGroups'
import { editSidebar, useNavLayout } from '@devflow/kit/routing/useNavLayout'
import { useNavDrag, type NavDrag } from './useNavDrag'
import { type NavEntries, NavLink, withName } from './nav/NavLink'
import { useNotch } from './nav/notch'
import { EditNav } from './nav/EditNav'

/** `current` is the open page's or project's path. */
export function SidebarNav({ rail, current, entries, noProjects }: {
  rail: boolean; current: string; entries: NavEntries; noProjects: boolean
}) {
  const layout = useNavLayout()
  const list = useRef<HTMLElement>(null)
  const editing = layout.editing && !rail
  const { drag, shown, grab } = useNavDrag(list, !editing)
  const notch = useNotch(list, [current, rail, editing, layout.sections, layout.folded, layout.all, layout.labels, drag, shown.map(s => s.items.join()).join('|'), Object.keys(entries).length], `${current}|${rail}|${editing}`)
  // The notch's first placement is instant (nothing slides in on load); after that it animates between items.
  const [notchMoves, setNotchMoves] = useState(false)
  useEffect(() => {
    if (!notch || notchMoves) return
    let r2 = 0
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setNotchMoves(true)) })
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
  }, [notch, notchMoves])
  // Entering or leaving edit mode swaps the whole list: start at its top (scroll anchoring would otherwise keep
  // the clicked "Edit sidebar" link's spot and land mid-list).
  useLayoutEffect(() => { list.current?.closest('.scroll-area-inner')?.scrollTo({ top: 0 }) }, [editing])
  // The open page's mark waits while the page itself is held, alone or in its group.
  const holding = !!drag && (drag.kind === 'item' ? drag.key === current : !!shown.find(s => s.id === drag.key)?.items.includes(current))
  // On touch a press and move scrolls the list; there the edit mode's handles move things.
  const hold = (d: NavDrag) => (e: React.PointerEvent<HTMLElement>) => { if (e.pointerType === 'mouse' && !(e.target as Element).closest('.nav-more, .menu')) grab(d)(e) }

  return (
    <nav ref={list} className="nav" aria-label="Main" data-editing={editing || undefined} data-dragging={drag ? drag.kind : undefined} onDragStart={e => e.preventDefault()}>
      <span className="notch" aria-hidden="true" data-on={(!!notch && !editing && !holding) || undefined} data-animate={(notchMoves && !notch?.follow) || undefined}
        style={notch ? { transform: `translateY(${notch.top}px)`, height: notch.height } : undefined} />
      {editing ? <EditNav entries={entries} /> : <>
        {shown.map(sec => {
          const items = sec.items.filter(p => entries[p])
          // With no projects yet, their group is the way to the first one.
          const first = sec.id === PROJECTS_GROUP && noProjects && isOn('projects')
          // A group whose last page is being dragged out stays, so it can go back.
          const emptied = !!drag && !items.length && !!layout.sections.find(s => s.id === sec.id)?.items.some(p => entries[p])
          if (!items.length && !(first && !rail) && !emptied) return null
          const named = !!sec.name.trim()
          const folded = named && !rail && layout.folded.includes(sec.id)
          // Many projects: the first few, always with the pinned ones, the open one and the one being dragged.
          const few = Math.max(PROJECTS_SHOWN, items.filter(p => entries[p].project?.pinned).length)
          const many = sec.id === PROJECTS_GROUP && items.length > few
          const short = sec.id === PROJECTS_GROUP && !layout.all
          const lifted = (p: string) => drag?.kind === 'item' && drag.key === p
          const away = (p: string, i: number) => p !== current && !lifted(p) && (folded || (short && i >= few))
          const more = many && short ? items.filter((p, i) => i >= few && p !== current && !lifted(p)).length : 0
          const waiting = items.reduce((n, p) => n + (p === current ? 0 : entries[p].count ?? 0), 0)
          return (
            <div className="nav-group" key={sec.id} data-section={sec.id} data-folded={folded || undefined} data-limit={short ? few : undefined}
              data-lifted={(drag?.kind === 'section' && drag.key === sec.id) || undefined}>
              {named && (
                <div className="nav-heading" data-flip={`h:${sec.id}`}>
                  <button type="button" className="nav-label" aria-expanded={!folded} tabIndex={rail ? -1 : 0}
                    onPointerDown={hold({ kind: 'section', key: sec.id })} onClick={() => layout.toggleFold(sec.id)}
                    onContextMenu={e => { e.preventDefault(); editSidebar({ section: sec.id }) }}>
                    <span>{sec.name}</span><ChevronDown size={12} className="nav-fold" />
                  </button>
                  {folded && waiting > 0 && <span className="nav-folded-count" aria-label={`${waiting} inside`}>{waiting > 99 ? '99+' : waiting}</span>}
                  {sec.id === PROJECTS_GROUP && isOn('projects') && !rail && !first && <IconButton small label="New project" tooltipSide="right" onClick={() => newProject()}><Plus size={15} /></IconButton>}
                </div>
              )}
              <div className="nav-items">
                {items.map((p, i) => (
                  <div key={p} className="nav-item-fold" data-flip={`i:${p}`} data-folded={away(p, i) || undefined} data-lifted={lifted(p) || undefined} onPointerDown={hold({ kind: 'item', key: p })}>
                    <div><NavLink path={p} entry={withName(p, entries, layout.labels)} current={current === p} rail={rail} dragging={!!drag} /></div>
                  </div>
                ))}
                {(more > 0 || (many && !short)) && (
                  <div className="nav-item-fold" data-flip="more" data-folded={folded || undefined}><div>
                    <Tooltip content={short ? `Show ${more} more` : 'Show less'} side="right" labelOnly disabled={!rail || !!drag}>
                      <button type="button" className="nav-empty nav-show" aria-expanded={!short} aria-label={short ? `Show ${more} more ${more === 1 ? 'project' : 'projects'}` : 'Show fewer projects'} onClick={() => layout.showAll(short)}>
                        <ChevronDown size={18} strokeWidth={1.8} /><span className="nav-text">{short ? `Show ${more} more` : 'Show less'}</span>
                      </button>
                    </Tooltip>
                  </div></div>
                )}
                {first && !rail && !folded && <button type="button" className="nav-empty" onClick={() => newProject()}><Plus size={18} /><span className="nav-text">New project</span></button>}
              </div>
            </div>
          )
        })}
      </>}
    </nav>
  )
}
