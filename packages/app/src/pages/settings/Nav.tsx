import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { href } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { cx, SearchField } from '@devflow/ui'
import { inGroups, type SettingsSection } from '../../shell/settingsNav'
import { findSettings, sectionsNow } from '../../shell/settingsSearch'

/** The list of pages under their headings, with the search above it. `pages`: as a phone has it, each row opens a page. */
export function SettingsNav({ current, go, pages, focus, extra }: { /** Its search has the focus as it opens. */ focus?: boolean; current?: string; go: (place: string) => void; pages?: boolean; /** Before the first heading. */ extra?: readonly { id: string; label: string; icon: SettingsSection['icon'] }[] }) {
  const [q, setQ] = useState(''), box = useRef<HTMLDivElement>(null), sections = sectionsNow()
  const found = useMemo(() => findSettings(q), [q]), asked = !!q.trim()
  // Its code came after the window, which took the focus.
  useEffect(() => { if (focus) box.current?.querySelector('input')?.focus({ preventScroll: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // The list can be longer than its window, and a link or the search opens any page.
  useEffect(() => { if (!asked) box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [current, asked])
  const move = (e: React.KeyboardEvent) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('input, .set-result')], at = all.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? all[at + 1] : e.key === 'ArrowUp' ? all[at - 1] : null
    if (next && asked) { e.preventDefault(); next.focus() }
  }
  const row = ({ id, label, icon: Icon }: { id: string; label: string; icon: SettingsSection['icon'] }) => (
    <a key={id} href={href(`settings/${id}`)} aria-current={current === id ? 'page' : undefined} onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); go(id) } }}>
      {pages ? <span className="key-icon set-icon" aria-hidden="true"><Icon size={16} /></span> : <Icon size={15} aria-hidden="true" />}
      <span className="set-nav-label">{label}</span>{pages && <ChevronRight size={16} className="set-list-go" aria-hidden="true" />}
    </a>
  )
  return (
    <div className="set-side" ref={box} onKeyDown={move}>
      {!onPhone() && <SearchField size="s" value={q} onChange={setQ} placeholder="Find a setting…" aria-label="Find a setting" spellCheck={false}
        onKeyDown={e => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); go(found[0].place) } }} />}
      {asked ? <div className="set-results" role="group" aria-label="Settings found">
        {found.map(r => <button key={r.place} type="button" className="set-result" onClick={() => go(r.place)}><span>{r.label}</span>{r.where && <span>{r.where}</span>}</button>)}
        {!found.length && <p>No setting for “{q.trim()}”</p>}
      </div> : <nav className={cx('set-nav', pages && 'set-pages')} aria-label="Settings sections">
        {!!extra?.length && <div className="set-nav-group">{extra.map(row)}</div>}
        {inGroups(sections).map(g => <div key={g.name} className="set-nav-group" role="group" aria-label={g.name}><h3>{g.name}</h3>{g.sections.map(row)}</div>)}
      </nav>}
    </div>
  )
}
