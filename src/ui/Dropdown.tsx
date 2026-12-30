import React, { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { autoUpdate, flip, offset, shift, size as sizeMw, useFloating } from '@floating-ui/react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Portal, cx, useMergedRefs, useOutsidePress, usePlaceAgain, usePresence, useStableId } from './core'
import { ScrollArea } from './ScrollArea'

export interface DropdownOption<T extends string = string> {
  value: T
  label: string
  description?: string
  icon?: ReactNode
  disabled?: boolean
  /** Options with the same group are listed together under its name. */
  group?: string
  /** Extra words that match in search (aliases, ids). */
  keywords?: string
  /** How many items carry this value (a table's filter), shown at the option's end. */
  count?: number
  /** A line above it: an option that does something else than choose (“New status…”). */
  divided?: boolean
  /** Small buttons at its end that do something else with it (edit it), without choosing it. They close the list, unless `keepOpen`. */
  actions?: { label: string; icon: ReactNode; run: () => void; keepOpen?: boolean }[]
}

type OptionInput<T extends string> = T | DropdownOption<T>

interface BaseProps<T extends string> {
  options: readonly OptionInput<T>[]
  /** Accessible name when there's no visible <label> (Field gives one through `id`). */
  label?: string
  placeholder?: string
  /** Show a search box. 'auto' (default): when there are more than 7 options. */
  searchable?: boolean | 'auto'
  searchPlaceholder?: string
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  size?: 's' | 'm'
  /** 'field' (default) looks like an input; 'ghost' is borderless until hovered (inline property editors). */
  variant?: 'field' | 'ghost'
  className?: string
  id?: string
  name?: string
  emptyText?: string
  /** Shown at the start of the closed button. */
  icon?: ReactNode
  /** Words before the value on the closed button ("Status: Open"); the button shows just these when nothing is picked. */
  prefix?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
}
interface SingleProps<T extends string> extends BaseProps<T> {
  multiple?: false
  value: T | null
  onChange: (value: T | null) => void
  /** Adds a first option that clears the value, with this label ("None", "Any status"). */
  allowEmpty?: string
}
interface MultiProps<T extends string> extends BaseProps<T> {
  multiple: true
  value: T[]
  onChange: (value: T[]) => void
  allowEmpty?: never
}
export type DropdownProps<T extends string> = SingleProps<T> | MultiProps<T>

const EMPTY = '\u0000empty'
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const normalize = <T extends string>(o: OptionInput<T>): DropdownOption<T> => (typeof o === 'string' ? { value: o, label: o } : o)

/** The label with the searched text marked. */
export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const i = fold(text).indexOf(fold(query))
  if (i < 0) return <>{text}</>
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + query.length)}</mark>{text.slice(i + query.length)}</>
}

/**
 * A dropdown that picks one value (or several with `multiple`), with search for long lists.
 * Keyboard: ↓ ↑ Enter or Space opens; ↓ ↑ Home End PageUp PageDown move; Enter picks; Escape or Tab closes;
 * typing searches (or jumps to the first match when there's no search box). Screen readers get the ARIA
 * combobox + listbox pattern with aria-activedescendant, selected state and a result count.
 */
function DropdownInner<T extends string>(props: DropdownProps<T>, forwarded: React.Ref<HTMLButtonElement>) {
  const { options: raw, label, placeholder = 'Choose…', searchable = 'auto', searchPlaceholder = 'Search…', disabled, invalid,
    required, size = 'm', variant = 'field', className, id, name, emptyText = 'No matches', prefix } = props
  const multiple = props.multiple === true
  const selected = useMemo(() => new Set<string>(multiple ? (props.value as T[]) : props.value ? [props.value as T] : []), [multiple, props.value])

  const options = useMemo(() => {
    const list = raw.map(normalize)
    if (!multiple && props.allowEmpty !== undefined) list.unshift({ value: EMPTY as T, label: props.allowEmpty })
    return list
  }, [raw, multiple, !multiple && props.allowEmpty])
  const withSearch = searchable === 'auto' ? options.length > 7 : searchable
  // When some options have an icon, every option keeps the column, so the labels line up.
  const hasIcons = options.some(o => o.icon)

  const listId = useStableId()
  const optionId = (i: number) => `${listId}-o${i}`
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ text: '', at: 0 })
  const ref = useMergedRefs(triggerRef, forwarded)

  const { refs, floatingStyles, placement, isPositioned, update } = useFloating({
    placement: 'bottom-start',
    open,
    strategy: 'fixed', transform: false,  // left/top, so the open animation's scale can't move it
    middleware: [
      offset(6), flip({ padding: 8 }), shift({ padding: 8 }),
      sizeMw({
        padding: 8,
        apply({ rects, availableHeight, elements }) {
          elements.floating.style.minWidth = `${Math.max(rects.reference.width, 180)}px`
          // The whole popup (search and foot too) fits the room on its side; the list scrolls inside it.
          elements.floating.style.setProperty('--dropdown-room', `${Math.max(160, availableHeight)}px`)
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  })
  const setTrigger = useMergedRefs(ref, refs.setReference)
  const { mounted, state } = usePresence(open, 140)
  usePlaceAgain(open, isPositioned, update)

  const filtered = useMemo(() => {
    const q = fold(query.trim())
    if (!q) return options
    const scored = options
      .filter(o => o.value !== EMPTY)
      .map(o => {
        const l = fold(o.label)
        const rank = l.startsWith(q) ? 0 : l.includes(q) ? 1 : fold(`${o.keywords ?? ''} ${o.description ?? ''} ${o.value}`).includes(q) ? 2 : -1
        return { o, rank }
      })
      .filter(x => x.rank >= 0)
    return scored.sort((a, b) => a.rank - b.rank).map(x => x.o)
  }, [options, query])

  const enabledIndex = (from: number, dir: 1 | -1) => {
    for (let n = 0, i = from; n < filtered.length; n++, i += dir) {
      const k = (i + filtered.length) % filtered.length
      if (!filtered[k].disabled) return k
    }
    return -1
  }

  const openList = (initialQuery = '') => {
    if (disabled) return
    setQuery(initialQuery)
    setOpen(true)
  }
  const close = (focusTrigger = true) => {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true })
  }

  // On open, start on the selected option (or the first). Then focus the search or the list.
  // Before the next key: an Enter right after a letter is for the row that letter found.
  useLayoutEffect(() => {
    if (!open) return
    const i = filtered.findIndex(o => selected.has(o.value) || (o.value === EMPTY && !selected.size))
    setActive(i >= 0 ? i : enabledIndex(0, 1))
  }, [open])
  useEffect(() => {
    if (!open || !mounted || !isPositioned) return  // hidden until placed, and a hidden element can't take focus
    ;(popRef.current?.querySelector<HTMLElement>('.dropdown-search input') ?? listRef.current)?.focus({ preventScroll: true })
  }, [open, mounted, isPositioned])
  // While searching, the best match is active.
  useLayoutEffect(() => { if (open && query) setActive(enabledIndex(0, 1)) }, [query])
  useEffect(() => {
    if (active < 0) return
    document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
  }, [active])

  useOutsidePress(open, [triggerRef, popRef], () => close(false))

  const pick = (o: DropdownOption<T>) => {
    if (o.disabled) return
    if (multiple) {
      const next = new Set(selected)
      if (next.has(o.value)) next.delete(o.value)
      else next.add(o.value)
      ;(props.onChange as (v: T[]) => void)(options.map(x => x.value).filter(v => next.has(v)) as T[])
      return
    }
    ;(props.onChange as (v: T | null) => void)(o.value === EMPTY ? null : o.value)
    close()
  }

  const onListKey = (e: React.KeyboardEvent) => {
    const move = (to: number) => { e.preventDefault(); if (to >= 0) setActive(to) }
    switch (e.key) {
      case 'ArrowDown': return move(enabledIndex(active + 1, 1))
      case 'ArrowUp': return move(enabledIndex(active - 1, -1))
      case 'Home': if (!withSearch || !query) return move(enabledIndex(0, 1)); return
      case 'End': if (!withSearch || !query) return move(enabledIndex(filtered.length - 1, -1)); return
      case 'PageDown': return move(enabledIndex(Math.min(active + 8, filtered.length - 1), 1))
      case 'PageUp': return move(enabledIndex(Math.max(active - 8, 0), -1))
      case 'Enter': e.preventDefault(); if (filtered[active]) pick(filtered[active]); return
      case ' ':
        if (withSearch) return
        e.preventDefault(); if (filtered[active]) pick(filtered[active]); return
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(); return
      case 'Tab': e.preventDefault(); close(); return
    }
    // No search box: typing jumps to the first option starting with what was typed.
    if (!withSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopPropagation()  // a letter here is not a shortcut of the page
      const t = typeahead.current
      t.text = Date.now() - t.at < 700 ? t.text + e.key : e.key
      t.at = Date.now()
      const i = filtered.findIndex(o => !o.disabled && fold(o.label).startsWith(fold(t.text)))
      if (i >= 0) setActive(i)
    }
  }

  const onTriggerKey = (e: React.KeyboardEvent) => {
    if (open) {
      // Typed before focus reached the search box: send it there.
      if (withSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        setQuery(q => q + e.key)
        popRef.current?.querySelector<HTMLInputElement>('.dropdown-search input')?.focus()
      } else if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Home', 'End', 'PageDown', 'PageUp'].includes(e.key)) onListKey(e)
      return
    }
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList() }
    else if (withSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); openList(e.key) }
  }

  const chosen = options.filter(o => o.value !== EMPTY && selected.has(o.value))
  const display = multiple
    ? chosen.length === 0 ? null : chosen.length <= 2 ? chosen.map(o => o.label).join(', ') : `${chosen.length} selected`
    : chosen[0]?.label ?? (!multiple && props.allowEmpty !== undefined && props.value == null && !prefix ? props.allowEmpty : null)
  const side = placement.startsWith('top') ? 'top' : 'bottom'

  // Group headers go before the first option of each group (only when not searching).
  let lastGroup: string | undefined
  return (
    <>
      <button ref={setTrigger} id={id} type="button" role="combobox" disabled={disabled}
        className={cx('dropdown-trigger', `dropdown-${variant}`, size === 's' && 'small', className)}
        aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-required={required || undefined} aria-invalid={invalid || props['aria-invalid'] || undefined}
        aria-describedby={props['aria-describedby']} data-placeholder={display ? undefined : 'true'} data-empty={chosen.length ? undefined : ''} data-prefix={prefix ? '' : undefined} data-open={open || undefined}
        onClick={() => (open ? close() : openList())} onKeyDown={onTriggerKey}>
        {/* The chosen option's own icon (a project's mark) stands in for the generic one. */}
        {(!multiple && chosen[0]?.icon) ? <span className="dropdown-lead chosen" aria-hidden="true">{chosen[0].icon}</span>
          : props.icon && <span className="dropdown-lead" aria-hidden="true">{props.icon}</span>}
        <span className="dropdown-value">
          {prefix ? <>{prefix}{display ? <span className="dropdown-prefixed">: {display}</span> : null}</> : display ?? placeholder}
        </span>
        <ChevronDown size={14} className="dropdown-chevron" aria-hidden="true" />
      </button>
      {name && (multiple ? [...selected] : [...selected].slice(0, 1)).map(v => <input key={v} type="hidden" name={name} value={v} />)}
      {mounted && (
        <Portal>
          <div ref={el => { popRef.current = el; refs.setFloating(el) }} className="dropdown-pop popover" data-state={open ? 'open' : 'closed'} data-side={side} data-align={placement.split('-')[1]}
            data-placed={isPositioned || !open || undefined} style={floatingStyles} onKeyDown={onListKey}>
            {withSearch && (
              <div className="dropdown-search">
                <Search size={14} aria-hidden="true" />
                <input type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
                  aria-activedescendant={active >= 0 ? optionId(active) : undefined} aria-label={label ? `Search ${label}` : 'Search options'}
                  placeholder={searchPlaceholder} value={query} onChange={e => setQuery(e.target.value)} autoComplete="off" spellCheck={false} />
              </div>
            )}
            <ScrollArea className="dropdown-scroll" focusable={false}>
              <div ref={listRef} id={listId} role="listbox" className="dropdown-list" aria-label={label ?? 'Options'}
                aria-multiselectable={multiple || undefined} tabIndex={withSearch ? -1 : 0}
                aria-activedescendant={!withSearch && active >= 0 ? optionId(active) : undefined}>
                {filtered.map((o, i) => {
                  const isSelected = o.value === EMPTY ? !selected.size : selected.has(o.value)
                  const header = !query && o.group && o.group !== lastGroup
                  lastGroup = o.group
                  return (
                    <React.Fragment key={o.value}>
                      {header && <div className="dropdown-group" role="presentation">{o.group}</div>}
                      <div id={optionId(i)} role="option" aria-selected={isSelected} aria-disabled={o.disabled || undefined}
                        className={cx('dropdown-option', i === active && 'active', o.value === EMPTY && 'empty-choice', o.divided && !query && 'divided')}
                        onPointerMove={() => { if (i !== active && !o.disabled) setActive(i) }}
                        onPointerDown={e => e.preventDefault()}
                        onClick={() => pick(o)}>
                        {multiple && <span className="dropdown-check" data-on={isSelected || undefined} aria-hidden="true">{isSelected && <Check size={11} strokeWidth={3} />}</span>}
                        {hasIcons && <span className="dropdown-icon" aria-hidden="true">{o.icon}</span>}
                        <span className="dropdown-text">
                          <span className="dropdown-label"><Highlight text={o.label} query={query.trim()} /></span>
                          {o.description && <span className="dropdown-desc">{o.description}</span>}
                        </span>
                        {o.count !== undefined && <span className="dropdown-count">{o.count}</span>}
                        {o.actions?.map(a => (
                          // mousedown: focus stays in the list, so the arrow keys and Enter still work on it.
                          <button key={a.label} type="button" className="dropdown-action" tabIndex={-1} aria-label={a.label} title={a.label}
                            onMouseDown={e => e.preventDefault()}
                            onClick={e => { e.stopPropagation(); if (!a.keepOpen) close(); a.run() }}>{a.icon}</button>
                        ))}
                        {!multiple && isSelected && <Check size={14} className="dropdown-tick" aria-hidden="true" />}
                      </div>
                    </React.Fragment>
                  )
                })}
                {!filtered.length && <div className="dropdown-none">{emptyText}{query && <> for “{query}”</>}</div>}
              </div>
            </ScrollArea>
            {multiple && chosen.length > 0 && (
              <div className="dropdown-foot">
                <span className="muted">{chosen.length} selected</span>
                <button type="button" className="link-btn" onClick={() => (props.onChange as (v: T[]) => void)([])}>Clear</button>
              </div>
            )}
            <span className="visually-hidden" role="status" aria-live="polite">{query ? `${filtered.length} result${filtered.length === 1 ? '' : 's'}` : ''}</span>
          </div>
        </Portal>
      )}
    </>
  )
}

export const Dropdown = forwardRef(DropdownInner) as <T extends string>(p: DropdownProps<T> & { ref?: React.Ref<HTMLButtonElement> }) => React.ReactElement

/** The old API (a single value with an optional "none" choice), now backed by Dropdown. */
export function Select<T extends string>({ value, options, onChange, label, className = '', allowEmpty, ...rest }:
  { value: T | null; options: readonly (T | DropdownOption<T>)[]; onChange: (v: T | null) => void; label?: string; className?: string; allowEmpty?: string } & Omit<BaseProps<T>, 'options'>) {
  const ghost = /\bghost\b/.test(className)
  return <Dropdown value={value} options={options} onChange={onChange} label={label} allowEmpty={allowEmpty} className={className}
    variant={ghost ? 'ghost' : rest.variant} {...rest} />
}
