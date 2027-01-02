import React, { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { cx } from './core'
import { locked } from './locked'

/**
 * Content that folds open and shut, its height easing. Closed, it can't be reached by keyboard or screen reader.
 * It is first drawn when it first opens, and stays after that so it can fold away smoothly.
 */
export function Fold({ open, id, children, className }: { open: boolean; id?: string; children: ReactNode; className?: string }) {
  const [drawn, setDrawn] = useState(open)
  useEffect(() => { if (open) setDrawn(true) }, [open])
  return (
    <div id={id} className={cx('fold', className)} data-open={open || undefined} {...locked(!open)}>
      <div className="fold-inner">{drawn && children}</div>
    </div>
  )
}

/** The chevron that opens and closes a Fold: it turns as it does. */
export function FoldToggle({ open, onToggle, label, controls, children, className, across }: {
  open: boolean; onToggle: () => void; label: string; controls?: string; children?: ReactNode; className?: string
  /** A whole line with its name on it: no tooltip, which would only repeat it. */
  across?: boolean
}) {
  return (
    <button type="button" className={cx('fold-toggle', across && 'across', className)} aria-expanded={open} aria-controls={controls} aria-label={label} title={across ? undefined : label}
      onClick={e => { e.stopPropagation(); onToggle() }}>
      {children}<ChevronRight size={14} className="fold-chevron" aria-hidden="true" />
    </button>
  )
}

/** Open or shut, remembered in this browser under `key`; `fallback` until it is first changed. */
export function useFolded(key: string, fallback: boolean): [boolean, () => void] {
  const store = 'devflow-folds'
  const read = () => { try { const v = (JSON.parse(localStorage.getItem(store) ?? '{}') as Record<string, boolean>)[key]; return v ?? fallback } catch { return fallback } }
  const [open, setOpen] = useState(read)
  useEffect(() => { setOpen(read()) }, [key, fallback]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => setOpen(o => {
    const next = !o
    try { const all = JSON.parse(localStorage.getItem(store) ?? '{}') as Record<string, boolean>; all[key] = next; localStorage.setItem(store, JSON.stringify(all)) } catch { /* private mode */ }
    return next
  })
  return [open, toggle]
}
