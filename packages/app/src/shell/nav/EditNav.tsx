import React, { useEffect, useRef, useState } from 'react'
import { GripDots } from '@devflow/ui/drag'
import { Check, Eye, EyeOff, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { IconButton, Tooltip } from '@devflow/ui'
import { ALWAYS } from '@devflow/kit/routing/navGroups'
import { useNavLayout } from '@devflow/kit/routing/useNavLayout'
import { useNavDrag } from '../useNavDrag'
import { type NavEntries, withName } from './NavLink'

/* ─────────────────────────────── Edit mode ─────────────────────────────── */

/**
 * Edit mode: every group and page gets a 6-dot handle (drag it, or focus it and use ↑ ↓), a name field, and a
 * hide/delete button. While dragging, the row follows the pointer and the others slide aside live; the move is
 * saved on release (Esc cancels; useNavDrag). Groups can be reordered, added and removed. Hidden pages wait at the bottom.
 */
export function EditNav({ entries }: { entries: NavEntries }) {
  const layout = useNavLayout()
  const box = useRef<HTMLDivElement>(null)
  const { drag, shown, grab } = useNavDrag(box)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.menu')) return
      e.preventDefault()
      layout.setEditing(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
          // A group whose pages aren't there yet (no Google service connected) has nothing to arrange.
          if (sec.items.length && !sec.items.some(p => entries[p])) return null
          return (
            <div key={sec.id} className="nav-edit-group" data-section={sec.id}
              data-lifted={(drag?.kind === 'section' && drag.key === sec.id) || undefined}>
              <div className="nav-edit-head nav-edit-row" data-edit-section={sec.id} data-flip={`h:${sec.id}`}>
                <input className="nav-edit-input group" value={sec.name} placeholder="No heading" aria-label="Group name" maxLength={40}
                  onChange={e => { layout.renameSection(sec.id, e.target.value); const el = e.currentTarget; if (el.scrollWidth <= el.clientWidth) el.scrollLeft = 0 }}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() } }} />
                <span className="nav-edit-count" aria-label={`${sec.items.filter(p => entries[p]).length} items`}>{sec.items.filter(p => entries[p]).length}</span>
                <IconButton small className="nav-edit-btn" label={layout.sections.length < 2 ? 'The last group can’t be removed' : `Remove group${sec.items.length ? ' (what’s in it moves up)' : ''}`}
                  disabled={layout.sections.length < 2} tooltipSide="right" onClick={() => layout.removeSection(sec.id, x => !!entries[x])}>
                  <Trash2 size={14} />
                </IconButton>
                <Handle label={`Move group ${sec.name || 'without a heading'}`} onGrab={grab({ kind: 'section', key: sec.id })}
                  onNudge={by => layout.moveSection(sec.id, si + by)} />
              </div>
              {sec.items.map(p => {
                const entry = entries[p]
                if (!entry) return null
                const label = withName(p, entries, layout.labels).label
                return (
                  <div key={p} className="nav-edit-row" data-edit-path={p} data-flip={`i:${p}`}
                    data-lifted={(drag?.kind === 'item' && drag.key === p) || undefined}>
                    <span className="nav-edit-icon">{entry.icon}</span>
                    {entry.project ? <span className="nav-edit-name project">{label}</span> : <NameField value={label} placeholder={entry.label} onChange={v => layout.renameItem(p, v)} />}
                    {p !== ALWAYS && <IconButton small className="nav-edit-btn" label="Hide" tooltipSide="right" onClick={() => layout.hideItem(p)}><EyeOff size={14} /></IconButton>}
                    <Handle label={`Move ${label}`} onGrab={grab({ kind: 'item', key: p })} onNudge={by => layout.nudgeItem(p, by, x => !!entries[x])} />
                  </div>
                )
              })}
              {!sec.items.length && <div className="nav-edit-empty">Drag something here</div>}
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
            const entry = entries[p]
            if (!entry) return null
            return (
              <div key={p} className="nav-edit-row hidden" data-hidden-path={p}>
                <span className="nav-edit-icon">{entry.icon}</span>
                <span className="nav-edit-name">{withName(p, entries, layout.labels).label}</span>
                <IconButton small className="nav-edit-btn" label="Show" tooltipSide="right" onClick={() => layout.showItem(p)}><Eye size={14} /></IconButton>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

/** A page's name. Cleared, it goes back to the default when you leave the field, not while you type. */
function NameField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input className="nav-edit-input" value={draft ?? value} placeholder={placeholder} aria-label={`Name for ${placeholder}`} maxLength={40}
    onChange={e => { setDraft(e.target.value); onChange(e.target.value) }} onBlur={() => setDraft(null)}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur() } }} />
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
      <GripDots />
    </button>
  )
}
