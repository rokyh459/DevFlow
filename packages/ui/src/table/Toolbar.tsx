import { useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, CalendarRange, ChevronDown, ChevronsDownUp, ChevronsUpDown, Download, Rows2, Rows4, RotateCcw, RefreshCw, SlidersHorizontal, X } from 'lucide-react'
import { RangeCalendar } from '../Calendar'
import { Button, IconButton } from '../Button'
import { cx } from '../core'
import { Dropdown } from '../Dropdown'
import { Menu, type MenuEntry } from '../Menu'
import { Checkbox, SearchField, Segmented } from '../fields'
import { Popover } from '../Popover'
import { ScrollArea } from '../ScrollArea'
import { Tooltip } from '../Tooltip'
import { isDateFilter, type TableColumn, type TableDensity, type TableFilter, type TableSort, type TableView } from '../table-model'
import { type SavedProps, TableBar } from './types'

/* ════════════════════════════ Toolbar ════════════════════════════ */

export function Toolbar<T>(p: {
  search: string; onSearch: (s: string) => void; wait: number; searchable: boolean; searchPlaceholder: string
  filters: TableFilter<T>[]; active: Record<string, string[]>; counts: Record<string, Map<string, number>>
  onFilter: (id: string, values: string[]) => void; onClearFilters: () => void
  canReset: boolean; onReset: () => void; onReload?: () => void; reloading?: boolean
  view: TableView; onView?: (v: TableView) => void; views: { id: string; label: string; icon: ReactNode }[]
  /** Columns and density mean something in this view; and so does an order. */
  options: boolean; canSort: boolean
  columns: TableColumn<T>[]; hidden: string[]; onHidden: (hidden: string[]) => void
  density: TableDensity; onDensity: (d: TableDensity) => void
  expand?: { all: () => void; none: () => void; any: boolean }
  actions?: ReactNode; lead?: ReactNode
  /** The box that ticks everything, in a view with no heading to hold it. */
  all?: ReactNode
  sortable: TableColumn<T>[]; sort: TableSort | null; onSort: (s: TableSort | null) => void
  download?: { label: string; title: string; formats: MenuEntry<string>[]; run: (format: string) => void }
  saved?: SavedProps
}) {
  // A typed search is applied a beat later, so a long list doesn't re-filter on every keystroke.
  const [text, setText] = useState(p.search)
  useEffect(() => setText(p.search), [p.search])
  useEffect(() => {
    if (text === p.search) return
    const t = setTimeout(() => p.onSearch(text), p.wait)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const chips = p.filters.flatMap(f => {
    const picked = p.active[f.id] ?? []
    if (isDateFilter(f)) {
      const [from, to] = picked
      if (!from && !to) return []
      return [{ key: f.id, label: f.label, value: from && to ? `${short(from)} – ${short(to)}` : from ? `from ${short(from)}` : `until ${short(to)}`, remove: () => p.onFilter(f.id, []) }]
    }
    return f.options.filter(o => picked.includes(o.value)).map(o => ({
      key: `${f.id}:${o.value}`, label: f.label, value: o.label, remove: () => p.onFilter(f.id, picked.filter(v => v !== o.value)),
    }))
  })

  const bar = useContext(TableBar)
  const head = (
      <div className="dt-head">
        {p.lead && <div className="dt-lead">{p.lead}</div>}
        {p.all}
        {p.searchable && (
          <SearchField wrapperClassName="dt-search" value={text} onChange={setText} placeholder={p.searchPlaceholder} aria-label="Search" size="s" />
        )}
        {(p.filters.length > 0 || p.canReset) && (
        <ScrollArea axis="x" className="dt-filters" innerClassName="dt-filters-inner" focusable={false}>
        {p.filters.map(f => isDateFilter(f)
          ? <DateFilter key={f.id} label={f.label} value={p.active[f.id] ?? []} onChange={v => p.onFilter(f.id, v)} />
          : (
            <Dropdown key={f.id} multiple size="s" variant="ghost" className="dt-filter" prefix={f.label} label={`Filter by ${f.label}`}
              value={p.active[f.id] ?? []} onChange={v => p.onFilter(f.id, v)}
              options={f.options.map(o => ({ value: o.value, label: o.label, icon: o.icon, count: p.counts[f.id]?.get(o.value) ?? 0 }))} />
          ))}
        {p.canReset && (
          <button type="button" className="dt-reset" onClick={p.onReset}><RotateCcw size={13} />Reset</button>
        )}
        </ScrollArea>
        )}
        <div className="dt-tools">
        {p.canSort && p.sortable.length > 0 && (
          <Dropdown size="s" variant="ghost" className="dt-filter" prefix="Sort" label="Sort by" allowEmpty="Usual order"
            value={p.sort ? `${p.sort.id}:${p.sort.direction}` : null}
            onChange={v => { if (!v) return p.onSort(null); const [id, direction] = v.split(':'); p.onSort({ id, direction: direction as 'asc' | 'desc' }) }}
            options={p.sortable.flatMap(c => [{ value: `${c.id}:asc`, label: `${c.header} ↑` }, { value: `${c.id}:desc`, label: `${c.header} ↓` }])} />
        )}
        {p.saved && (p.saved.canSave || p.saved.list.length > 0) && <SavedViews {...p.saved} />}
        {p.download && <Menu label={p.download.title} placement="bottom-end" items={p.download.formats} onPick={p.download.run}
          trigger={t => <Button size="s" variant="ghost" className="dt-download" icon={<Download size={15} />} aria-label={p.download!.title} title={p.download!.title} {...t}><span>{p.download!.label}</span></Button>} />}
        {p.onReload && (
          <IconButton small variant="ghost" label="Reload" onClick={p.onReload} aria-busy={p.reloading || undefined}>
            <RefreshCw size={15} className={cx(p.reloading && 'dt-spin')} />
          </IconButton>
        )}
        {p.onView && (
          <Segmented size="s" label="View" value={p.view} onChange={v => p.onView!(v)}
            options={p.views.map(v => ({ value: v.id, label: <span className="sr-only">{v.label}</span>, icon: <span className="dt-view-icon" title={v.label}>{v.icon}</span> }))} />
        )}
        {p.options && <ViewOptions {...p} />}
        </div>
        {p.actions && <div className="dt-actions-slot">{p.actions}</div>}
      </div>
  )
  return (
    <div className="dt-toolbar">
      {bar === undefined ? head : bar && createPortal(head, bar)}
      {chips.length > 0 && (
        <ul className="dt-chips" aria-label="Active filters">
          {chips.map(c => (
            <li key={c.key} className="dt-chip">
              <span className="muted">{c.label}:</span> {c.value}
              <button type="button" aria-label={`Remove ${c.label}: ${c.value}`} onClick={c.remove}><X size={11} /></button>
            </li>
          ))}
          <li><button type="button" className="link-btn dt-clear" onClick={p.onClearFilters}>Clear all</button></li>
        </ul>
      )}
    </div>
  )
}
/** Searches kept under a name: a click brings one back, and what is on now can be kept too. */
function SavedViews({ list, now, canSave, open, save, remove }: SavedProps) {
  const [name, setName] = useState('')
  return (
    <Popover label="Saved filters" placement="bottom-end" width="16.5rem" trigger={t => (
      <Tooltip content="Saved filters" labelOnly>
        <button type="button" {...t} className="btn ghost small icon dt-saved" aria-label="Saved filters" data-on={now ? '' : undefined}><Bookmark size={15} /></button>
      </Tooltip>
    )}>
      {close => (
        <div className="dt-pop">
          <div className="dt-pop-head">Saved filters</div>
          {list.length > 0 && <ul className="dt-saved-list">{list.map(v => (
            <li key={v.name}>
              <button type="button" className="dt-opt" aria-pressed={v === now} onClick={() => { open(v); close() }}><Bookmark size={14} /><span>{v.name}</span></button>
              <IconButton small variant="ghost" label={`Remove “${v.name}”`} onClick={() => remove(v.name)}><X size={13} /></IconButton>
            </li>
          ))}</ul>}
          {canSave ? (
            <form className="dt-saved-new" data-clean onSubmit={e => { e.preventDefault(); if (!name.trim()) return; save(name.trim()); setName(''); close() }}>
              <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Name what is on now" aria-label="Name for these filters" maxLength={40} />
              <Button size="s" type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
            </form>
          ) : !now && <p className="muted">Search or filter first.</p>}
        </div>
      )}
    </Popover>
  )
}

const short = (day: string) => new Date(`${day}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function DateFilter({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [from = '', to = ''] = value
  const on = !!(from || to)
  return (
    <Popover label={`${label} range`} placement="bottom-start" whole width="17.5rem" trigger={t => (
      <button type="button" {...t} className="dropdown-trigger dropdown-ghost small dt-filter" data-prefix="" data-placeholder={on ? undefined : 'true'}>
        <CalendarRange size={14} aria-hidden="true" />
        <span className="dropdown-value">{label}{on && <span className="dropdown-prefixed">: {from ? short(from) : '…'} – {to ? short(to) : '…'}</span>}</span>
        <ChevronDown size={14} className="dropdown-chevron" aria-hidden="true" />
      </button>
    )}>
      <div className="dt-pop">
        <div className="dt-pop-head">{label}</div>
        <RangeCalendar label={`${label} range`} value={[from, to]} onChange={onChange} />
        {on && <button type="button" className="link-btn" onClick={() => onChange([])}>Clear dates</button>}
      </div>
    </Popover>
  )
}

function ViewOptions<T>(p: {
  columns: TableColumn<T>[]; hidden: string[]; onHidden: (h: string[]) => void
  density: TableDensity; onDensity: (d: TableDensity) => void
  expand?: { all: () => void; none: () => void; any: boolean }
}) {
  const hideable = p.columns.filter(c => c.hideable !== false)
  const shownCount = p.columns.length - p.hidden.length
  const hiddenHere = hideable.filter(c => p.hidden.includes(c.id)).length
  return (
    <Popover label="Table options" width="15.5rem" className="dt-opts-pop" trigger={t => (
      <Tooltip content="Table options" labelOnly>
        <button type="button" {...t} className="btn ghost small icon" aria-label="Table options"><SlidersHorizontal size={15} /></button>
      </Tooltip>
    )}>
      <div className="dt-opts">
        <section className="dt-opts-sec">
          <h4 className="dt-pop-head">Density</h4>
          <Segmented size="s" label="Density" value={p.density} onChange={p.onDensity}
            options={[{ value: 'comfortable', label: 'Comfortable', icon: <Rows2 size={14} /> }, { value: 'compact', label: 'Compact', icon: <Rows4 size={14} /> }]} />
        </section>
        {hideable.length > 0 && (
          <section className="dt-opts-sec">
            <h4 className="dt-pop-head">
              Columns<span className="dt-pop-count">{hideable.length - hiddenHere}/{hideable.length}</span>
              {hiddenHere > 0 && <button type="button" className="dt-pop-link" onClick={() => p.onHidden(p.hidden.filter(h => !hideable.some(c => c.id === h)))}>Show all</button>}
            </h4>
            <ScrollArea className="dt-opts-cols" innerClassName="dt-opts-cols-inner" focusable={false}>
              {hideable.map(c => {
                const shown = !p.hidden.includes(c.id)
                return (
                  <Checkbox key={c.id} label={c.header} checked={shown} disabled={shown && shownCount === 1}
                    onChange={on => p.onHidden(on ? p.hidden.filter(h => h !== c.id) : [...p.hidden, c.id])} />
                )
              })}
            </ScrollArea>
          </section>
        )}
        {p.expand && (
          <section className="dt-opts-sec dt-opts-actions">
            <button type="button" className="dt-opt" onClick={p.expand.all}><ChevronsUpDown size={15} />Expand all on page</button>
            <button type="button" className="dt-opt" onClick={p.expand.none} disabled={!p.expand.any}><ChevronsDownUp size={15} />Collapse all</button>
          </section>
        )}
      </div>
    </Popover>
  )
}
