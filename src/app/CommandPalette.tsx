import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Search, CornerDownLeft, Plus, ArrowRight, CheckSquare, FolderKanban, FileText, Bug, Code2, Play, RefreshCw, Moon, PanelLeft } from 'lucide-react'
import { db } from '../database/db'
import { displayKey } from '../core/model/ids'
import { requestSync } from '../core/sync/client'
import { Dialog, Kbd, ScrollArea } from '../ui'
import { NAV } from './Shell'
import { editSidebar } from './SidebarNav'
import { act } from './hooks'
import { navigate, setParam } from './router'
import { useUi } from './state'
import { newProject } from '../features/projects/Projects'
import { parseQuickAdd } from '../features/tasks/TaskRow'

interface Item { id: string; label: string; hint?: string; icon: React.ReactNode; group: string; run: () => void }

/** ⌘K: jump to any record or page, or run a command. The same actions agents call. */
export function CommandPalette() {
  const open = useUi(s => s.paletteOpen)
  const setOpen = useUi(s => s.setPalette)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(!useUi.getState().paletteOpen) }
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')
      if (!typing && !e.metaKey && !e.ctrlKey && e.key === '/') { e.preventDefault(); setOpen(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <Dialog open={open} onClose={() => setOpen(false)} label="Command palette">
      {/* Always rendered: the dialog keeps it mounted until its fade-out has finished (so the close animates with
          the content still in it) and unmounts it after, so each open starts with an empty search. */}
      <PaletteBody close={() => setOpen(false)} />
    </Dialog>
  )
}

function PaletteBody({ close }: { close: () => void }) {
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const ws = useUi(s => s.workspaceId)
  const listRef = useRef<HTMLDivElement>(null)

  const loaded = useLiveQuery(async () => {
    if (!ws) return []
    const [workspace, tasks, projects, notes, bugs, snippets] = await Promise.all([
      db.workspaces.get(ws),
      db.tasks.where('workspaceId').equals(ws).filter(t => !t.deletedAt).toArray(),
      db.projects.where('workspaceId').equals(ws).filter(t => !t.deletedAt).toArray(),
      db.notes.where('workspaceId').equals(ws).filter(t => !t.deletedAt).toArray(),
      db.bugs.where('workspaceId').equals(ws).filter(t => !t.deletedAt).toArray(),
      db.snippets.where('workspaceId').equals(ws).filter(t => !t.deletedAt).toArray(),
    ])
    const key = (id: string) => displayKey(workspace?.key, id)
    const go = (fn: () => void) => () => { close(); fn() }
    return [
      ...projects.map(p => ({ id: p.id, label: p.name, hint: p.status, icon: <FolderKanban size={14} />, group: 'Projects', run: go(() => navigate(`projects/${p.id}`)) })),
      ...tasks.map(t => ({ id: t.id, label: t.title, hint: `${key(t.id)} · ${t.status}`, icon: <CheckSquare size={14} />, group: 'Tasks', run: go(() => setParam('task', t.id)) })),
      ...bugs.map(b => ({ id: b.id, label: b.title, hint: `${key(b.id)} · ${b.status}`, icon: <Bug size={14} />, group: 'Bugs', run: go(() => navigate('bugs', { bug: b.id })) })),
      ...notes.map(n => ({ id: n.id, label: n.title, hint: n.kind === 'doc' ? 'Doc' : 'Note', icon: <FileText size={14} />, group: 'Notes', run: go(() => navigate(`notes/${n.id}`)) })),
      ...snippets.map(s => ({ id: s.id, label: s.title, hint: s.language, icon: <Code2 size={14} />, group: 'Snippets', run: go(() => navigate(`snippets/${s.id}`)) })),
    ] as Item[]
  }, [ws])
  const records = loaded ?? []

  const items = useMemo(() => {
    const go = (fn: () => void) => () => { close(); fn() }
    const term = q.trim().toLowerCase()
    const commands: Item[] = [
      ...(term ? [{ id: 'new-task', label: `Create task “${parseQuickAdd(q).title}”`, icon: <Plus size={14} />, group: 'Commands', run: go(() => act('task.create', { ...parseQuickAdd(q).fields, title: parseQuickAdd(q).title, today: true })) }] : []),
      { id: 'new-project', label: 'New project…', icon: <Plus size={14} />, group: 'Commands', run: go(newProject) },
      { id: 'timer', label: 'Start a timer', icon: <Play size={14} />, group: 'Commands', run: go(() => act('timer.start', {}, { quiet: true })) },
      { id: 'sync', label: 'Sync now', icon: <RefreshCw size={14} />, group: 'Commands', run: go(() => ws && requestSync(ws).then(r => useUi.getState().toast(r.ok ? { text: 'Synced' } : { text: r.error, tone: 'error' }))) },
      { id: 'edit-sidebar', label: 'Edit sidebar', hint: 'Groups, order, names', icon: <PanelLeft size={14} />, group: 'Commands', run: go(() => editSidebar()) },
      { id: 'theme', label: 'Toggle dark mode', icon: <Moon size={14} />, group: 'Commands', run: go(() => useUi.getState().setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')) },
      ...NAV.flatMap(g => g.items).concat([{ path: 'activity', label: 'Activity' }, { path: 'sync', label: 'Sync' }, { path: 'settings', label: 'Settings' }, { path: 'trash', label: 'Trash' }, { path: 'notifications', label: 'Notifications' }, { path: 'sandbox', label: 'Sandbox (UI components)' }] as any)
        .map((n: any) => ({ id: `go-${n.path}`, label: `Go to ${n.label}`, icon: <ArrowRight size={14} />, group: 'Go to', run: go(() => navigate(n.path)) })),
    ]
    if (!term) return [...commands.filter(c => c.group !== 'Go to').slice(0, 4), ...commands.filter(c => c.group === 'Go to')]
    const score = (s: string) => { const i = s.toLowerCase().indexOf(term); return i < 0 ? -1 : i === 0 ? 2 : 1 }
    // Best group first (by its best match), then best matches within each group; "Create task" always last.
    const scored = [...records, ...commands.slice(1)]
      .map(item => ({ item, s: Math.max(score(item.label), item.hint ? score(item.hint) - 1 : -1) }))
      .filter(x => x.s >= 0)
    const groupBest = new Map<string, number>()
    for (const x of scored) groupBest.set(x.item.group, Math.max(groupBest.get(x.item.group) ?? -1, x.s))
    const groupOrder = ['Projects', 'Tasks', 'Bugs', 'Notes', 'Snippets', 'Commands', 'Go to']
    scored.sort((a, b) => (groupBest.get(b.item.group)! - groupBest.get(a.item.group)!)
      || groupOrder.indexOf(a.item.group) - groupOrder.indexOf(b.item.group) || b.s - a.s)
    return [...scored.slice(0, 30).map(x => x.item), { ...commands[0], group: 'Create' }]
  }, [q, records])

  useEffect(() => setIndex(0), [q])
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [index])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => Math.min(items.length - 1, i + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => Math.max(0, i - 1)) }
    // Until the index has loaded, Enter would only see "Create task" and make a duplicate of what you searched for.
    if (e.key === 'Enter') { e.preventDefault(); if (loaded) items[index]?.run() }
  }

  let lastGroup = ''
  return (
    <div className="palette" onKeyDown={onKey}>
      <div className="palette-input">
        <Search size={16} className="faint" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search tasks, projects, notes… or type a new task"
          role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={items[index] ? `pal-${items[index].id}` : undefined} aria-label="Search or run a command" />
        <Kbd>esc</Kbd>
      </div>
      <ScrollArea className="palette-scroll" innerClassName="palette-list" id="palette-list" role="listbox" scrollerRef={listRef as any} focusable={false}>
        {items.map((item, i) => {
          const header = item.group !== lastGroup ? (lastGroup = item.group) : null
          return (
            <React.Fragment key={item.id}>
              {header && <div className="label palette-group">{header}</div>}
              <div id={`pal-${item.id}`} role="option" aria-selected={i === index} className="palette-item" onMouseMove={() => setIndex(i)} onClick={item.run}>
                <span className="faint">{item.icon}</span>
                <span className="palette-label">{item.label}</span>
                {item.hint && <span className="key">{item.hint}</span>}
                {i === index && <CornerDownLeft size={13} className="faint" />}
              </div>
            </React.Fragment>
          )
        })}
        {!items.length && <p className="muted" style={{ padding: 'var(--s-4)' }}>Nothing matches “{q}”.</p>}
      </ScrollArea>
    </div>
  )
}
