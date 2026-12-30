import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react-dom'
import { address, contactsSearch, lastPerson } from '@devflow/core/google/api'
import { useGoogle } from '@devflow/kit/google/google'
import { Input } from '@devflow/ui'
import { Portal, useStableId } from '@devflow/ui/core'

interface Hit { name: string; email: string }

/**
 * A field for one or more email addresses, with commas between them. With Google Contacts connected it suggests people
 * for the one being typed; without, or when Google doesn't answer, it is a plain field.
 */
export function PeopleInput({ value, onValue, bare, ...rest }: { value: string; onValue: (v: string) => void; /** Only the address, without the name. */ bare?: boolean } & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'size'>) {
  const on = !!useGoogle()?.services.includes('contacts')
  const [hits, setHits] = useState<Hit[]>([])
  const [active, setActive] = useState(0)
  const [typing, setTyping] = useState(false)
  const listId = useStableId()
  const input = useRef<HTMLInputElement>(null)
  const at = lastPerson(value), term = value.slice(at).trim()
  const open = on && typing && hits.length > 0
  const { refs, floatingStyles } = useFloating({
    placement: 'bottom-start', open, strategy: 'fixed', transform: false, whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 }), size({ padding: 8, apply: ({ rects, elements }) => { elements.floating.style.width = `${rects.reference.width}px` } })],
  })
  useEffect(() => {
    if (!on || !typing || term.length < 2 || /[<>]/.test(term)) { setHits([]); return }
    let live = true
    const t = setTimeout(() => contactsSearch(term, 8).then(found => {
      if (!live) return
      const taken = value.slice(0, at).toLowerCase()
      setHits(found.flatMap(c => c.emails.map(email => ({ name: c.name, email }))).filter(h => !taken.includes(h.email.toLowerCase()) && h.email.toLowerCase() !== term.toLowerCase()).slice(0, 6))
      setActive(0)
    }, () => { if (live) setHits([]) }), 180)
    return () => { live = false; clearTimeout(t) }
  }, [on, typing, term])
  // The box, not a wrapper around it: a Field puts its label in the line of the control right inside it.
  useLayoutEffect(() => { refs.setReference(input.current?.closest('.control') ?? null) }, [])
  const pick = (h: Hit) => {
    const before = value.slice(0, at).trimEnd()
    onValue(`${before}${before ? ' ' : ''}${bare ? h.email : address(h)}, `)
    setHits([])
    input.current?.focus()
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return
    const move = (by: number) => { e.preventDefault(); setActive(i => (i + by + hits.length) % hits.length) }
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey) || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); pick(hits[active]) }
    // Only the list closes, not the window around it.
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setHits([]) }
  }
  return (
    <>
      <Input {...rest} ref={input} value={value} inputMode="email" autoComplete="off" onKeyDown={onKeyDown}
        onChange={e => { setTyping(true); onValue(e.target.value) }} onBlur={() => setTyping(false)}
        {...(on ? { role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': open, 'aria-controls': open ? listId : undefined, 'aria-activedescendant': open ? `${listId}-${active}` : undefined } : {})} />
      {open && (
        <Portal>
          <div ref={refs.setFloating} id={listId} role="listbox" aria-label="People" className="popover g-people" data-state="open" data-placed="true" style={floatingStyles}>
            {hits.map((h, i) => (
              // Pressed, not clicked: the field would lose focus first and the list would be gone.
              <div key={h.email} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'dropdown-option active' : 'dropdown-option'}
                onPointerMove={() => setActive(i)} onPointerDown={e => { e.preventDefault(); pick(h) }}>
                <span className="dropdown-text"><span className="dropdown-label">{h.name || h.email}</span>{h.name && <span className="dropdown-desc">{h.email}</span>}</span>
              </div>
            ))}
          </div>
        </Portal>
      )}
    </>
  )
}
