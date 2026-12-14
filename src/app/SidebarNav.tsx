import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Eye, EyeOff, GripVertical, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { IconButton, Menu, Tooltip } from '../ui'
import { NAV, SYSTEM_NAV, type NavItem } from './nav'
import { href } from './router'
import { useNavLayout, useSidebar, type NavSection } from './sidebar'

export type NavCount = { count: number; attention?: boolean }

const ITEMS = Object.fromEntries([...NAV, ...SYSTEM_NAV].flatMap(g => g.items).map(i => [i.path, i])) as Record<string, NavItem>
const labelOf = (path: string, labels: Record<string, string>) => labels[path] ?? ITEMS[path]?.label ?? path

/** Opens edit mode (expanding the rail first) and optionally focuses one field: a page's or a group's name. */
export function editSidebar(focus?: { path?: string; section?: string }) {
  if (useSidebar.getState().collapsed) useSidebar.getState().setCollapsed(false)
  useNavLayout.getState().setEditing(true)
  if (!focus) return
  const selector = focus.path ? `[data-edit-path="${focus.path}"]` : `[data-edit-section="${focus.section}"]`
  // Wait for the edit rows to render.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>(`${selector} input`)
    input?.focus()
    input?.select()
  }))
}

/* ─────────────────────────────── Normal mode ─────────────────────────────── */

/** One nav link. In the icon rail its label becomes a tooltip; counts become a dot on the icon. */
function NavLink({ item, label, current, count, rail, editable }: {
  item: NavItem; label: string; current: boolean; count?: NavCount; rail: boolean; editable: boolean
}) {
  const { path, icon: Icon } = item
  const n = count?.count ?? 0
  const countText = n ? `, ${n}${count?.attention ? ' waiting' : ''}` : ''
  const more = useRef<HTMLElement | null>(null)
  const pick = (v: string) => {
    if (v === 'rename') editSidebar({ path })
    else if (v === 'hide') useNavLayout.getState().hideItem(path)
    else if (v === 'edit') editSidebar()
  }
  return (
    <div className="nav-item" data-path={path} onContextMenu={editable ? e => { e.preventDefault(); more.current?.click() } : undefined}>
      <Tooltip content={n ? `${label} · ${n}` : label} side="right" labelOnly disabled={!rail}>
        <a href={href(path)} className="nav-link" draggable={false} aria-current={current ? 'page' : undefined} aria-label={rail || n ? `${label}${countText}` : undefined}>
          <span className="nav-icon"><Icon size={18} strokeWidth={1.8} />{n ? <span className={`nav-dot ${count?.attention ? 'attention' : ''}`} /> : null}</span>
          <span className="nav-text">{label}</span>
          {n ? <span className={`count ${count?.attention ? 'attention' : ''}`} aria-hidden="true">{n > 99 ? '99+' : n}</span> : null}
        </a>
      </Tooltip>
      {editable && (
        <Menu label={`${label} options`} onPick={pick} placement="right-start"
          items={[
            { value: 'rename', label: 'Rename', icon: <Pencil size={14} /> },
            { value: 'hide', label: 'Hide from sidebar', icon: <EyeOff size={14} /> },
            'divider',
            { value: 'edit', label: 'Edit sidebar…', icon: <GripVertical size={14} /> },
          ]}
          trigger={({ ref, ...props }) => (
            <button type="button" className="nav-more" aria-label={`${label} options`} tabIndex={-1}
              ref={el => { more.current = el; ref(el) }} {...props}>
              <MoreHorizontal size={15} />
            </button>
          )} />
      )}
    </div>
  )
}

/**
 * The notch: the active item takes the stage's colour and joins it with two inverted curves, so the page reads
 * as coming out of the selected item. It slides between items (measured from the DOM, animated by CSS).
 */
function useNotch(list: React.RefObject<HTMLElement | null>, deps: unknown[], revealKey: string) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  // Only links that are laid out count (in edit mode the system pages are display: none).
  const activeLink = (root: HTMLElement) => {
    const a = root.querySelector<HTMLElement>('a.nav-link[aria-current="page"]')
    return a && a.offsetParent ? a : null
  }
  // Scroll the active page into view only when the page or the mode changes, never because the list was edited.
  useLayoutEffect(() => {
    const root = list.current
    const active = root && activeLink(root)
    const scroller = root?.closest<HTMLElement>('.scroll-area-inner')
    if (!active || !scroller) return
    const room = 20
    const a = active.getBoundingClientRect(), v = scroller.getBoundingClientRect()
    if (a.top - room < v.top) scroller.scrollBy({ top: a.top - room - v.top })
    else if (a.bottom + room > v.bottom) scroller.scrollBy({ top: a.bottom + room - v.bottom })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey])
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    const measure = () => {
      const active = activeLink(root)
      const top = active ? active.getBoundingClientRect().top - root.getBoundingClientRect().top : 0
      setBox(active ? { top, height: active.offsetHeight } : null)
    }
    measure()
    // Re-measure whenever anything above the active link changes size: counts arriving, the web font loading,
    // the timer chip appearing. Observing the list alone misses moves that don't change its height.
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    root.querySelectorAll('a, .nav-group, .nav-items').forEach(el => ro.observe(el))
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return box
}

export function SidebarNav({ rail, section, counts }: { rail: boolean; section: string; counts: Record<string, NavCount> }) {
  const layout = useNavLayout()
  const list = useRef<HTMLElement>(null)
  const editing = layout.editing && !rail
  const notch = useNotch(list, [section, rail, editing, layout.sections, layout.folded, layout.labels], `${section}|${rail}|${editing}`)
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

  return (
    <nav ref={list} className="nav" aria-label="Main" data-editing={editing || undefined}>
      <span className="notch" aria-hidden="true" data-on={(!!notch && !editing) || undefined} data-animate={notchMoves || undefined}
        style={notch ? { transform: `translateY(${notch.top}px)`, height: notch.height } : undefined} />
      {editing ? <EditNav /> : layout.sections.map(sec => {
        if (!sec.items.length) return null
        const named = !!sec.name.trim()
        const folded = named && !rail && layout.folded.includes(sec.id)
        const shown = folded ? sec.items.filter(p => p === section) : sec.items
        return (
          <div className="nav-group" key={sec.id} data-section={sec.id} data-folded={folded || undefined}>
            {named && (
              <button type="button" className="nav-label" aria-expanded={!folded} tabIndex={rail ? -1 : 0}
                onClick={() => layout.toggleFold(sec.id)}
                onContextMenu={e => { e.preventDefault(); editSidebar({ section: sec.id }) }}>
                <span>{sec.name}</span><ChevronDown size={12} className="nav-fold" />
              </button>
            )}
            <div className="nav-items">
              {shown.map(p => ITEMS[p] && (
                <NavLink key={p} item={ITEMS[p]} label={labelOf(p, layout.labels)} current={section === p} rail={rail} count={counts[p]} editable />
              ))}
            </div>
          </div>
        )
      })}
      {SYSTEM_NAV.map(({ items }, gi) => (
        <div className="nav-group system" key={`s${gi}`}>
          <div className="nav-items">
            {items.map(item => <NavLink key={item.path} item={item} label={item.label} current={section === item.path} rail={rail} count={counts[item.path]} editable={false} />)}
          </div>
        </div>
      ))}
    </nav>
  )
}

/* ─────────────────────────────── Edit mode ─────────────────────────────── */

type Drag = { kind: 'item'; key: string } | { kind: 'section'; key: string }
type Target = { section?: string; index: number }

/** The sections as they'd be with the dragged thing at the target: what edit mode shows while dragging. */
function preview(sections: NavSection[], drag: Drag | null, target: Target | null): NavSection[] {
  if (!drag || !target) return sections
  if (drag.kind === 'section') {
    const rest = sections.filter(s => s.id !== drag.key)
    const moved = sections.find(s => s.id === drag.key)
    if (!moved) return sections
    rest.splice(Math.min(target.index, rest.length), 0, moved)
    return rest
  }
  const out = sections.map(s => ({ ...s, items: s.items.filter(p => p !== drag.key) }))
  const into = out.find(s => s.id === target.section)
  if (!into) return sections
  into.items.splice(Math.min(target.index, into.items.length), 0, drag.key)
  return out
}

/** Top of an element inside the edit list, from layout offsets (unaffected by transforms mid-animation). */
function offsetIn(el: HTMLElement, root: HTMLElement) {
  let top = 0
  for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) top += n.offsetTop
  return top
}
const translateY = (el: HTMLElement) => {
  const t = getComputedStyle(el).transform
  return t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0
}

/**
 * Edit mode: every group and page gets a 6-dot handle (drag it, or focus it and use ↑ ↓), a name field, and a
 * hide/delete button. While dragging, the row follows the pointer and the others slide aside live; the move is
 * saved on release (Esc cancels). Groups can be reordered, added and removed. Hidden pages wait at the bottom.
 */
function EditNav() {
  const layout = useNavLayout()
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const pointer = useRef({ y: 0, clientY: 0, grab: 0 })
  const targetRef = useRef<Target | null>(null)
  const shown = preview(layout.sections, drag, target)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.menu')) return
      e.preventDefault()
      if (dragRef.current) cancel()
      else layout.setEditing(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const dragRef = useRef<Drag | null>(null)
  const draggedEl = () => {
    const d = dragRef.current
    if (!d || !box.current) return null
    return box.current.querySelector<HTMLElement>(d.kind === 'item' ? `.nav-edit-row[data-edit-path="${d.key}"]` : `.nav-edit-group[data-section="${d.key}"]`)
  }
  /** Puts the lifted row exactly under the pointer, wherever its slot currently is. */
  const follow = () => {
    const el = draggedEl()
    if (!el || !box.current) return
    el.style.transform = `translateY(${pointer.current.y - pointer.current.grab - offsetIn(el, box.current)}px)`
  }

  /** Where the dragged thing would go for the pointer's position, measured against everything else's slots. */
  const where = (): Target | null => {
    const root = box.current, d = dragRef.current
    if (!root || !d) return null
    const y = pointer.current.y
    const groups = [...root.querySelectorAll<HTMLElement>(':scope > .nav-edit-group')]
    if (d.kind === 'section') {
      const others = groups.filter(g => g.dataset.section !== d.key)
      const i = others.findIndex(g => y < offsetIn(g, root) + g.offsetHeight / 2)
      return { index: i < 0 ? others.length : i }
    }
    let group = groups[groups.length - 1]
    for (const g of groups) if (y < offsetIn(g, root) + g.offsetHeight + 6) { group = g; break }
    const rows = [...group.querySelectorAll<HTMLElement>('.nav-edit-row[data-edit-path]')].filter(r => r.dataset.editPath !== d.key)
    const i = rows.findIndex(r => y < offsetIn(r, root) + r.offsetHeight / 2)
    return { section: group.dataset.section!, index: i < 0 ? rows.length : i }
  }
  const retarget = () => {
    const t = where()
    const cur = targetRef.current
    if (t && (!cur || cur.index !== t.index || cur.section !== t.section)) { targetRef.current = t; setTarget(t) }
    follow()
  }

  // Live reorder: after each render, everything that moved slides from where it was to its new slot (FLIP).
  const last = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    const next = new Map<string, number>()
    root.querySelectorAll<HTMLElement>('[data-flip]').forEach(el => {
      const key = el.dataset.flip!
      const top = offsetIn(el, root)
      next.set(key, top)
      const dragged = dragRef.current && (key === `i:${dragRef.current.key}` || key === `s:${dragRef.current.key}`)
      const before = last.current.get(key)
      if (dragged || before === undefined) return
      const from = before + translateY(el) - top
      if (Math.abs(from) < 0.5) return
      el.getAnimations().forEach(a => a.cancel())
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }], { duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
    })
    last.current = next
    follow()
  })

  const grab = (d: Drag) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !box.current) return
    e.preventDefault()
    const handle = e.currentTarget
    handle.focus({ preventScroll: true })
    const startY = e.clientY
    const row = handle.closest<HTMLElement>(d.kind === 'item' ? '.nav-edit-row' : '.nav-edit-group')!
    const rootTop = () => box.current!.getBoundingClientRect().top
    let started = false
    const scroller = box.current.closest<HTMLElement>('.scroll-area-inner')
    let raf = 0
    // Near the top or bottom edge, the list scrolls by itself so a page can travel anywhere.
    const autoscroll = () => {
      raf = requestAnimationFrame(autoscroll)
      if (!scroller) return
      const v = scroller.getBoundingClientRect(), cy = pointer.current.clientY, edge = 40
      const speed = cy < v.top + edge ? -Math.ceil((v.top + edge - cy) / 5) : cy > v.bottom - edge ? Math.ceil((cy - v.bottom + edge) / 5) : 0
      if (!speed) return
      scroller.scrollBy({ top: speed })
      pointer.current.y = cy - rootTop()
      retarget()
    }
    const move = (ev: PointerEvent) => {
      pointer.current.clientY = ev.clientY
      pointer.current.y = ev.clientY - rootTop()
      if (!started) {
        if (Math.abs(ev.clientY - startY) < 3) return
        started = true
        pointer.current.grab = startY - row.getBoundingClientRect().top
        dragRef.current = d
        document.documentElement.classList.add('nav-dragging')
        setDrag(d)
        raf = requestAnimationFrame(autoscroll)
      }
      retarget()
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      cancelAnimationFrame(raf)
      if (started) commit()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    stop.current = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); cancelAnimationFrame(raf) }
  }
  const stop = useRef<() => void>(() => {})

  const finish = () => {
    const el = draggedEl()
    if (el && box.current && dragRef.current) {
      // Remember where the lifted row is drawn, so it glides from the pointer into its slot.
      last.current.set(`${dragRef.current.kind === 'item' ? 'i' : 's'}:${dragRef.current.key}`, offsetIn(el, box.current) + translateY(el))
      el.style.transform = ''
    }
    dragRef.current = null
    targetRef.current = null
    document.documentElement.classList.remove('nav-dragging')
    setDrag(null)
    setTarget(null)
  }
  const commit = () => {
    const d = dragRef.current, t = targetRef.current
    finish()
    if (!d || !t) return
    if (d.kind === 'item' && t.section) layout.moveItem(d.key, t.section, t.index)
    if (d.kind === 'section') layout.moveSection(d.key, t.index)
  }
  const cancel = () => { stop.current(); finish() }

  const sectionIndex = (id: string) => layout.sections.findIndex(s => s.id === id)
  const newGroup = () => {
    const id = layout.addSection()
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(`[data-edit-section="${id}"] input`)
      input?.focus()
      input?.select()
    })
  }

  return (
    <>
      <div className="nav-edit-bar" role="status">
        <Pencil size={14} className="nav-edit-bar-icon" />
        <span className="nav-edit-bar-text">Editing sidebar</span>
        <button type="button" className="nav-edit-done" onClick={() => layout.setEditing(false)}><Check size={13} strokeWidth={2.5} />Done</button>
      </div>
      <div ref={box} className="nav-edit" data-dragging={drag ? drag.kind : undefined}>
        {shown.map(sec => {
          const si = sectionIndex(sec.id)
          return (
            <div key={sec.id} className="nav-edit-group" data-section={sec.id} data-flip={`s:${sec.id}`}
              data-lifted={(drag?.kind === 'section' && drag.key === sec.id) || undefined}>
              <div className="nav-edit-head nav-edit-row" data-edit-section={sec.id}>
                <input className="nav-edit-input group" value={sec.name} placeholder="No heading" aria-label="Group name" maxLength={40}
                  onChange={e => { layout.renameSection(sec.id, e.target.value); const el = e.currentTarget; if (el.scrollWidth <= el.clientWidth) el.scrollLeft = 0 }}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() } }} />
                <span className="nav-edit-count" aria-label={`${sec.items.length} pages`}>{sec.items.length}</span>
                <IconButton small className="nav-edit-btn" label={layout.sections.length < 2 ? 'The last group can’t be removed' : `Remove group${sec.items.length ? ' (its pages move up)' : ''}`}
                  disabled={layout.sections.length < 2} tooltipSide="right" onClick={() => layout.removeSection(sec.id)}>
                  <Trash2 size={14} />
                </IconButton>
                <Handle label={`Move group ${sec.name || 'without a heading'}`} onGrab={grab({ kind: 'section', key: sec.id })}
                  onNudge={by => layout.moveSection(sec.id, si + by)} />
              </div>
              {sec.items.map(p => {
                const item = ITEMS[p]
                if (!item) return null
                const Icon = item.icon
                return (
                  <div key={p} className="nav-edit-row" data-edit-path={p} data-flip={`i:${p}`}
                    data-lifted={(drag?.kind === 'item' && drag.key === p) || undefined}>
                    <Icon size={16} strokeWidth={1.8} className="nav-edit-icon" />
                    <input className="nav-edit-input" value={labelOf(p, layout.labels)} placeholder={item.label} aria-label={`Name for ${item.label}`} maxLength={40}
                      onChange={e => layout.renameItem(p, e.target.value)}
                      onBlur={e => { if (!e.target.value.trim()) layout.renameItem(p, '') }}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() } }} />
                    <IconButton small className="nav-edit-btn" label="Hide" tooltipSide="right" onClick={() => layout.hideItem(p)}><EyeOff size={14} /></IconButton>
                    <Handle label={`Move ${labelOf(p, layout.labels)}`} onGrab={grab({ kind: 'item', key: p })} onNudge={by => layout.nudgeItem(p, by)} />
                  </div>
                )
              })}
              {!sec.items.length && <div className="nav-edit-empty">Drag pages here</div>}
            </div>
          )
        })}
      </div>

      <div className="nav-edit-actions">
        <button type="button" className="nav-edit-add" onClick={newGroup}><Plus size={14} />New group</button>
        <Tooltip content="Back to the default groups, order and names">
          <button type="button" className="nav-edit-reset" onClick={() => layout.reset()}><RotateCcw size={13} />Reset</button>
        </Tooltip>
      </div>

      {layout.hidden.length > 0 && (
        <div className="nav-edit-hidden">
          <div className="nav-edit-hidden-label">Hidden</div>
          {layout.hidden.map(p => {
            const item = ITEMS[p]
            if (!item) return null
            const Icon = item.icon
            return (
              <div key={p} className="nav-edit-row hidden" data-hidden-path={p}>
                <Icon size={16} strokeWidth={1.8} className="nav-edit-icon" />
                <span className="nav-edit-name">{labelOf(p, layout.labels)}</span>
                <IconButton small className="nav-edit-btn" label="Show" tooltipSide="right" onClick={() => layout.showItem(p)}><Eye size={14} /></IconButton>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

/** The 6-dot handle, at the row's right end: press to drag the row; focused, ↑ and ↓ move it. */
function Handle({ label, onGrab, onNudge }: { label: string; onGrab: (e: React.PointerEvent<HTMLButtonElement>) => void; onNudge: (by: -1 | 1) => void }) {
  return (
    <button type="button" className="nav-grip" aria-label={`${label} (↑ ↓)`}
      onPointerDown={onGrab}
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        const self = e.currentTarget
        const row = self.closest<HTMLElement>('[data-edit-path], [data-edit-section]')
        const key = row?.dataset.editPath ? `[data-edit-path="${row.dataset.editPath}"]` : `[data-edit-section="${row?.dataset.editSection}"]`
        onNudge(e.key === 'ArrowUp' ? -1 : 1)
        // Keep focus on the moved row's handle after React re-renders it.
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`${key} .nav-grip`)?.focus())
      }}>
      <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" fill="currentColor">
        <circle cx="3" cy="3" r="1.25" /><circle cx="7" cy="3" r="1.25" /><circle cx="3" cy="7" r="1.25" />
        <circle cx="7" cy="7" r="1.25" /><circle cx="3" cy="11" r="1.25" /><circle cx="7" cy="11" r="1.25" />
      </svg>
    </button>
  )
}
