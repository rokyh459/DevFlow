import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cx, useMark, usePresence } from '../core'
import { Menu } from '../Menu'
import { Checkbox } from '../fields'
import { Tooltip } from '../Tooltip'
import { plural, type BulkAction } from './types'

/* ════════════════════════════ Selection dock ════════════════════════════ */

const somethingOpen = () => !!document.querySelector('[role="menu"], [role="dialog"]:not(.dt-dock), [role="listbox"], dialog[open]')

/** Ticks every row or card there is, or none. It stands in the list's own bar, before the search, or in the heading; its words are in its tooltip. */
export function SelectAll({ count, total, noun, onChange }: { count: number; total: number; noun: readonly [string, string]; onChange: (on: boolean) => void }) {
  const name = !total ? 'Select all' : total === 1 ? `Select the ${noun[0]}` : `Select all ${plural(total, noun)}`
  return (
    <Tooltip content={name} side="bottom" labelOnly>
      <div className="dt-all"><Checkbox aria-label={name} label="Select all" disabled={!total} checked={total > 0 && count === total} indeterminate={count > 0 && count < total} onChange={() => onChange(count < total)} /></div>
    </Tooltip>
  )
}

/** From roomy to tight: the first that fits is used (table-views.css). In the last the names are gone, so they are tooltips. */
const FITS = ['full', 'short', 'count', 'stacked', 'icons'] as const

/** While rows are ticked: a bar at the bottom of the screen, centred over the list, with the count and what to do. A screen with a list of its own can show it too. */
export function SelectionDock<T>({ anchor, count, total, noun, onSelectAll, actions, rows, onClear }: {
  anchor: React.RefObject<HTMLElement | null>; count: number; total: number; noun: readonly [string, string]; onSelectAll?: () => void
  actions: BulkAction<T>[]; rows: T[]; onClear: () => void
}) {
  const open = count > 0
  const { mounted, state } = usePresence(open, 200)
  // What it last showed stays while it slides away, so nothing changes under the pointer.
  const last = useRef({ count, actions, rows })
  if (open) last.current = { count, actions, rows }
  const shown = last.current
  const [box, setBox] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    if (!mounted) return
    const measure = () => {
      const el = anchor.current
      if (!el) return setBox(null)
      const r = el.getBoundingClientRect()
      setBox(was => (was && was.left === r.left && was.width === r.width ? was : { left: r.left, width: r.width }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (anchor.current) ro.observe(anchor.current)
    addEventListener('resize', measure)
    return () => { ro.disconnect(); removeEventListener('resize', measure) }
  }, [mounted, anchor])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !somethingOpen()) onClear() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, onClear])
  useMark('rowsTicked', open && state === 'open')
  const bar = useRef<HTMLDivElement | null>(null)
  const [bare, setBare] = useState(false)
  // After every change of what is in it, its count included; not while it leaves.
  useLayoutEffect(() => {
    const el = bar.current
    if (!open || !el) return
    const fit = FITS.find(f => { el.dataset.fit = f; return el.scrollWidth <= el.clientWidth }) ?? 'icons'
    setBare(fit === 'icons')
  })
  if (!mounted) return null
  const plain = shown.actions.filter(a => !a.danger)
  const danger = shown.actions.filter(a => a.danger)
  const button = (a: BulkAction<T>) => a.formats?.length ? (
    <Menu key={a.id} label={`${a.label} as`} placement="top" items={a.formats} onPick={f => a.run(shown.rows, onClear, f)}
      trigger={t => <button type="button" className="dt-dock-btn" aria-label={a.label} title={bare ? a.label : undefined} disabled={a.disabled} {...t}>{a.icon}<span>{a.label}</span></button>} />
  ) : (
    <button key={a.id} type="button" className={cx('dt-dock-btn', a.danger && 'danger')} aria-label={a.label} title={bare ? a.label : undefined}
      disabled={a.disabled} onClick={() => a.run(shown.rows, onClear)}>
      {a.icon}<span>{a.label}</span>
    </button>
  )
  return createPortal(
    <div className="dt-dock-wrap" style={box ? { left: box.left, width: box.width } : undefined}>
      <div className="dt-dock" role="toolbar" aria-label="Selected rows" data-state={open ? state : 'closed'}
        ref={el => { bar.current = el; if (el) el.inert = !open }}>  {/* set directly: React 18 doesn't know the attribute */}
        <span className="dt-dock-count" aria-live="polite">
          <span className="dt-dock-num" key={shown.count}>{shown.count}</span>
          <span className="dt-dock-of">of {plural(total, noun)}</span>
          <span className="dt-dock-word">selected</span>
        </span>
        {onSelectAll && <button type="button" className="dt-dock-btn subtle" onClick={onSelectAll}>Select all {total.toLocaleString()}</button>}
        <span className="dt-dock-rule" aria-hidden="true" />
        {plain.map(button)}
        {danger.length > 0 && <span className="dt-dock-rule" aria-hidden="true" />}
        {danger.map(button)}
        <span className="dt-dock-rule end" aria-hidden="true" />
        <Tooltip content="Clear selection" shortcut="Esc" labelOnly>
          <button type="button" className="dt-dock-btn icon" aria-label="Clear selection" onClick={onClear}><X size={15} /></button>
        </Tooltip>
      </div>
    </div>,
    document.body,
  )
}
