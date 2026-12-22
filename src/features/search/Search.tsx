import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArrowRight, Code2, CornerDownLeft, FileText, FolderKanban, Github, ListTodo, Moon, PanelLeft, Plus, Search as Glass, Settings as Gear, StickyNote, Keyboard, Repeat, Timer } from 'lucide-react'
import { excerpt, scoreOf, wordsOf } from '../../core/query'
import { useAuth } from '../../app/format'
import { useGoogle } from '../../app/google'
import { act } from '../../app/hooks'
import { APPROVALS, GITHUB, NAV, SETTINGS, SETTINGS_SECTIONS, UNSORTED } from '../../app/nav'
import { navigate } from '../../app/router'
import { editSidebar } from '../../app/SidebarNav'
import { useUi } from '../../app/state'
import { syncNow } from '../../app/syncNow'
import { ScrollArea } from '../../ui'
import { googleSources } from '../google/search'
import { newDoc, newNote, newTask } from '../home/create'
import { newProject } from '../projects/NewProject'
import { openSnippet } from '../snippets/Snippets'
import { openBlock } from '../routine/BlockForm'
import { openFocus } from '../routine/Focus'
import { openHabit, openRoutine } from '../routine/forms'
import { openShortcuts } from '../../app/shortcuts'
import { parseQuickAdd } from '../tasks/quickAdd'
import { githubSources } from './github'
import { useLocal, type Entry } from './local'
import { useOnline, type Found } from './online'
import './search.css'

/** Of one kind, while every kind is shown. */
const FEW = 5, MANY = 60
const LAST = 'Create'
const ORDER = ['Projects', 'Tasks', 'Docs', 'Notes', 'Milestones', 'Snippets', 'Habits', 'Routines', 'Journal', 'Issues', 'Pull requests', 'Folders', 'Phases', 'Commands', 'Go to', 'Notifications', 'Approvals', 'Workspaces', 'Releases', 'Branches', 'Commits']

/** Finds anything: what is in this workspace by its name and its text, then GitHub and Google. Also runs commands. */
export function Search({ close }: { close: () => void }) {
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<string | null>(null)
  /** The row Enter opens, by what it is: answers that come later don't move it. */
  const [at, setAt] = useState<string | null>(null)
  const list = useRef<HTMLElement>(null)
  const google = useGoogle(), signedIn = !!useAuth()
  const local = useLocal()
  const term = q.trim(), words = useMemo(() => wordsOf(q), [q])
  const sources = useMemo(() => [...(signedIn ? githubSources(local?.projects ?? []) : []), ...googleSources(google)], [signedIn, google, local?.projects])
  const online = useOnline(sources, q)

  const commands = useMemo<Entry[]>(() => {
    const projects = local?.projects.filter(p => p.status !== 'Done') ?? []
    const c = (id: string, label: string, icon: React.ReactNode, open: () => void, body = ''): Entry => ({ id, label, icon, open, body, group: 'Commands' })
    const pages = [...NAV.filter(n => !n.path.startsWith('google/') || google?.services.some(x => n.path === `google/${x}`))
      .map(n => (UNSORTED.includes(n) ? { ...n, label: `all ${n.label.toLowerCase()}` } : GITHUB.includes(n) ? { ...n, label: `GitHub ${n.label.toLowerCase()}` } : n)),
    APPROVALS, { path: 'notifications', label: 'Notifications' }, { path: 'activity', label: 'Activity' }, { path: 'trash', label: 'Trash' }, SETTINGS]
    return [
      c('new-task', 'New task…', <ListTodo size={15} />, () => newTask(projects), 'create add'), c('new-note', 'New note…', <StickyNote size={15} />, () => newNote(projects), 'create add write'),
      c('new-doc', 'New doc…', <FileText size={15} />, () => newDoc(projects), 'create add write document'), c('new-snippet', 'New snippet…', <Code2 size={15} />, () => openSnippet(), 'create add code'),
      c('new-habit', 'New habit…', <Repeat size={15} />, () => openHabit(), 'create add routine daily'), c('new-routine', 'New routine…', <Repeat size={15} />, () => openRoutine(), 'create add habits daily'),
      c('plan-time', 'Plan time…', <Timer size={15} />, () => openBlock(), 'block day schedule timeline today'),
      c('focus', 'Start the focus timer…', <Timer size={15} />, () => void openFocus(), 'pomodoro countdown concentrate'),
      c('new-project', 'New project…', <FolderKanban size={15} />, newProject, 'create add'), c('backup', 'Sync now', <Archive size={15} />, () => void syncNow(), 'backup back up save github'),
      c('theme', 'Switch light and dark', <Moon size={15} />, () => useUi.getState().setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'), 'theme mode appearance'),
      c('shortcuts', 'Keyboard shortcuts', <Keyboard size={15} />, openShortcuts, 'keys help hotkeys'),
      c('edit-sidebar', 'Edit sidebar', <PanelLeft size={15} />, () => editSidebar(), 'groups order names'),
      ...pages.map((n): Entry => ({ id: `go-${n.path}`, label: `Go to ${n.label}`, icon: <ArrowRight size={15} />, group: 'Go to', open: () => navigate(n.path) })),
      ...SETTINGS_SECTIONS.map((n): Entry => ({ id: `set-${n.id}`, label: `Settings: ${n.label}`, body: n.find, icon: <Gear size={15} />, group: 'Go to', open: () => navigate(`settings/${n.id}`) })),
    ]
  }, [local?.projects, google])

  const groups = useMemo<{ name: string; items: Found[] }[]>(() => {
    if (!term) return [
      { name: 'Recent', items: [...(local?.entries ?? [])].filter(e => e.at).sort((a, b) => b.at!.localeCompare(a.at!)).slice(0, FEW) },
      { name: 'Commands', items: commands.filter(c => c.group === 'Commands') },
      { name: 'Go to', items: commands.filter(c => c.id.startsWith('go-')) },
    ]
    const hits = [...(local?.entries ?? []), ...commands].map(e => ({ e, score: scoreOf(words, { title: e.label, keys: e.keys, body: `${e.body ?? ''} ${e.hint ?? ''}` }) })).filter(h => h.score > 0)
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
      ...(add.title ? [{ id: 'add-task', label: `Add “${add.title}” to Unsorted`, icon: <Plus size={15} />, group: LAST, open: () => void act('task.create', { ...add.fields, title: add.title }) }] : []),
      ...(signedIn ? [{ id: 'all-github', label: `Search all of GitHub for “${term}”`, icon: <Github size={15} />, group: LAST, open: () => navigate('github/search', { q: term }) }] : []),
    ] })
    return out
  }, [term, words, local?.entries, commands, online.found, signedIn])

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
      <ScrollArea className="search-scroll" innerClassName="search-list" id="search-list" role="listbox" aria-label="Results" scrollerRef={list as any} focusable={false}>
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
  const label = f.label.toLowerCase(), body = f.body?.toLowerCase(), inText = f.group !== 'Commands' && f.group !== 'Go to' && body && words.some(w => !label.includes(w) && body.includes(w))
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
  const any = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  return <>{text.split(any).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</>
}
