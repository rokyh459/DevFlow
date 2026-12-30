import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Plus, Search as Glass, Settings } from 'lucide-react'
import { excerpt, scoreOf, wordsOf } from '@devflow/core/query'
import { useGoogle } from '@devflow/kit/google/google'
import { act } from '@devflow/kit/data/hooks'
import { ScrollArea } from '@devflow/ui'
import { SETTINGS_SECTIONS } from '../../shell/settingsNav'
import { findsNow } from '../../shell/settingsSearch'
import { openSettings } from '@devflow/kit/routing/router'
import { CommandIcon } from '../../shell/commandIcons'
import { isHere, keysNow, runCommand, useBindings } from '@devflow/kit/shortcuts/shortcuts'
import { isOn, shows } from '@devflow/core/modules/flags'
import { COMMAND, COMMANDS } from '@devflow/core/shortcuts/commands'
import { parseQuickAdd } from '@devflow/kit/tasks/quickAdd'
import type { Entry, Found, Source } from '@devflow/kit/registry/search'
import { useLocal } from './local'
import { useOnline } from './online'
import './search.css'
import { every } from '@devflow/kit/registry/registry'

/** Of one kind, while every kind is shown. */
const FEW = 5, MANY = 60
const LAST = 'Create'
/** Shown before anything is typed, with those of the page; the others are found by their names. */
const FIRST = ['new.task', 'new.note', 'new.doc', 'new.snippet', 'new.project', 'create', 'focus', 'sync', 'theme', 'shortcuts', 'edit-sidebar']
const ORDER = ['Projects', 'Tasks', 'Docs', 'Notes', 'Milestones', 'Snippets', 'Habits', 'Routines', 'Journal', 'Issues', 'Pull requests', 'Folders', 'Phases', 'Commands', 'Go to', 'Settings', 'Notifications', 'Approvals', 'Workspaces', 'Releases', 'Branches', 'Commits']

/** Finds anything: what is in this workspace by its name and its text, then GitHub and Google. Also runs commands. */
export function Search({ close }: { close: () => void }) {
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<string | null>(null)
  /** The row Enter opens, by what it is: answers that come later don't move it. */
  const [at, setAt] = useState<string | null>(null)
  const list = useRef<HTMLElement>(null)
  const google = useGoogle()
  const local = useLocal(), bindings = useBindings(s => s.bindings)
  const [theirs, setTheirs] = useState<Source[]>([])
  useEffect(() => {
    let live = true
    void Promise.all(every('online').map(o => o.load())).then(l => { if (live) setTheirs(l.flat()) })
    return () => { live = false }
  }, [google])
  const term = q.trim(), words = useMemo(() => wordsOf(q), [q])
  const online = useOnline(theirs, q)

  const commands = useMemo<Entry[]>(() => COMMANDS.filter(c => c.id !== 'search' && shows('commands', c.id) && isHere(c) && (!c.id.startsWith('go.google/') || google?.services.some(x => c.id === `go.google/${x}`))).map(c => ({
    id: c.id, icon: <CommandIcon id={c.id} />, body: c.group === 'Settings' ? SETTINGS_SECTIONS.find(x => c.id === `settings.${x.id}`)?.find : c.find, mark: keysNow(c.id), open: () => void runCommand(c.id), group: c.group === 'Go to' || c.group === 'Settings' ? 'Go to' : 'Commands',
    label: c.group === 'Go to' ? `Go to ${c.label}` : c.group === 'Settings' ? `Settings: ${c.label.replace(/ settings$/, '')}` : c.label,
  })), [google, bindings])

  /** Each setting by its name; its page is a command. */
  const settings = useMemo<Entry[]>(() => findsNow().map(f => ({
    id: `setting:${f.section}/${f.id}`, icon: <Settings size={15} />, label: f.label, body: f.find, hint: SETTINGS_SECTIONS.find(x => x.id === f.section)?.label, group: 'Settings', open: () => openSettings(`${f.section}/${f.id}`),
  })), [google])

  const groups = useMemo<{ name: string; items: Found[] }[]>(() => {
    if (!term) return [
      { name: 'Recent', items: [...(local?.entries ?? [])].filter(e => e.at).sort((a, b) => b.at!.localeCompare(a.at!)).slice(0, FEW) },
      { name: 'Commands', items: [...commands.filter(c => COMMAND.get(c.id)!.scope !== 'app'), ...FIRST.flatMap(id => commands.filter(c => c.id === id))] },
      { name: 'Go to', items: commands.filter(c => c.id.startsWith('go.')) },
    ]
    const hits = [...(local?.entries ?? []), ...commands, ...settings].map(e => ({ e, score: scoreOf(words, { title: e.label, keys: e.keys, body: `${e.body ?? ''} ${e.hint ?? ''}` }) })).filter(h => h.score > 0)
      .sort((a, b) => b.score - a.score || (b.e.at ?? '').localeCompare(a.e.at ?? ''))
    const found = new Map<string, { best: number; items: Found[] }>()
    for (const { e, score } of hits) { const g = found.get(e.group) ?? { best: score, items: [] }; g.items.push(e); found.set(e.group, g) }
    // The kind with the best match first.
    const out = [...found].sort(([a, x], [b, y]) => y.best - x.best || ORDER.indexOf(a) - ORDER.indexOf(b)).map(([name, g]) => ({ name, items: g.items }))
    // What is found online goes under it, and never moves what is already there.
    const here = new Set(hits.map(h => h.e.id))
    for (const f of online.found) {
      if (here.has(f.id)) continue
      const g = out.find(x => x.name === f.group)
      if (g) g.items.push(f); else out.push({ name: f.group, items: [f] })
    }
    const add = parseQuickAdd(q, local?.projects)
    out.push({ name: LAST, items: [
      ...(add.title && isOn('tasks') ? [{ id: 'add-task', label: `Add “${add.title}” to Unsorted`, icon: <Plus size={15} />, group: LAST, open: () => void act('task.create', { ...add.fields, title: add.title }) }] : []),
      ...every('searchMore').map(m => ({ id: m.id, label: m.label(term), icon: <m.icon size={15} />, group: LAST, open: () => void m.open(term) })),
    ] })
    return out
  }, [term, words, local?.entries, commands, settings, online.found])

  // A kind that has nothing for the new words gives way to all of them.
  const kind = term && only && groups.some(g => g.name === only) ? only : null
  const shown = kind ? groups.filter(g => g.name === kind).map(g => ({ ...g, items: g.items.slice(0, MANY) })) : groups.map(g => ({ ...g, items: term ? g.items.slice(0, FEW) : g.items }))
  const rows = shown.flatMap(g => g.items)
  const index = Math.max(0, rows.findIndex(r => r.id === at)), current = rows[index]
  const kinds = term ? groups.filter(g => g.name !== LAST) : []

  useEffect(() => { setAt(null); list.current?.scrollTo({ top: 0 }) }, [q, kind])
  const move = (by: number) => {
    const next = rows[Math.max(0, Math.min(rows.length - 1, index + by))]
    if (!next) return
    setAt(next.id)
    requestAnimationFrame(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }))
  }
  const run = (f: Found) => { close(); f.open() }

  return (
    <div className="search" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close() } }}>
      <div className="search-field">
        <Glass size={17} aria-hidden="true" />
        <input autoFocus data-autofocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search everything, or type a command" spellCheck={false}
          role="combobox" aria-expanded aria-controls="search-list" aria-activedescendant={current ? `hit-${current.id}` : undefined} aria-label="Search or run a command"
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1) }
            // Until what is here has been read, Enter would only see "Add to Unsorted" and make a duplicate of what is looked for.
            if (e.key === 'Enter') { e.preventDefault(); if (local && current) run(current) }
          }} />
      </div>
      {kinds.length > 1 && <ScrollArea axis="x" className="search-kinds" innerClassName="search-kinds-in" role="group" aria-label="Kind of result" draggable focusable={false}>
        {[null, ...kinds.map(g => g.name)].map(name => (
          <button key={name ?? 'all'} type="button" aria-pressed={kind === name} onClick={() => setOnly(name)}>{name ?? 'All'}{name && <span>{Math.min(MANY, groups.find(g => g.name === name)!.items.length)}</span>}</button>
        ))}
      </ScrollArea>}
      <ScrollArea className="search-scroll" innerClassName="search-list" id="search-list" role="listbox" aria-label="Results" scrollerRef={list} focusable={false}>
        {term && local && !kinds.length && !online.waiting.length && <p className="search-none">Nothing found for “{term}”.</p>}
        {shown.map(g => {
          const more = groups.find(x => x.name === g.name)!.items.length - g.items.length
          return !!g.items.length && (
            <div key={g.name} role="group" aria-label={g.name}>
              <div className="search-group"><span className="label">{g.name}</span>{term && !kind && more > 0 && <button type="button" className="link-btn" onClick={() => setOnly(g.name)}>{more} more</button>}</div>
              {g.items.map(f => <Hit key={f.id} found={f} words={words} on={f.id === current?.id} point={() => setAt(f.id)} run={() => run(f)} />)}
            </div>
          )
        })}
      </ScrollArea>
      <p className="search-status" role="status">
        {online.waiting.length ? `Searching ${names(online.waiting)}…` : online.failed.length ? `${names(online.failed)} couldn’t be searched just now.` : ''}
      </p>
    </div>
  )
}

const names = (list: string[]) => (list.length < 2 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

function Hit({ found: f, words, on, point, run }: { found: Found; words: string[]; on: boolean; point: () => void; run: () => void }) {
  // Found by its text: show where.
  const label = f.label.toLowerCase(), body = f.body?.toLowerCase(), inText = f.group !== 'Commands' && f.group !== 'Go to' && f.group !== 'Settings' && body && words.some(w => !label.includes(w) && body.includes(w))
  return (
    <div id={`hit-${f.id}`} role="option" aria-selected={on} className="search-hit" onMouseMove={on ? undefined : point} onClick={run}>
      <span className="search-icon" aria-hidden="true">{f.icon}</span>
      <span className="search-text">
        <span className="search-label"><Marked text={f.label} words={words} /></span>
        {inText && <span className="search-excerpt"><Marked text={piece(words.filter(w => !label.includes(w)), f.body!)} words={words} /></span>}
      </span>
      {f.mark && <span className="search-hint search-mark">{f.mark}</span>}
      {f.hint && <span className="search-hint">{f.hint}</span>}
      <CornerDownLeft size={13} className="search-enter" aria-hidden="true" />
    </div>
  )
}

/** The text around a word, from the start of a word, without Markdown's marks. */
function piece(words: string[], body: string) {
  const text = excerpt(words, body), cut = !body.startsWith(text)
  return (cut ? `…${text.replace(/^\S*\s+/, '')}` : text).replace(/[*_`#|~]+/g, '')
}

/** The words that were found, marked. */
function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const found = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  return <>{text.split(found).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
}
