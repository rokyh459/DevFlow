import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ArrowRight, ArrowRightLeft, CheckSquare, Code2, CornerDownLeft, FileText, Flag, FolderKanban, Moon, PanelLeft, Plus, Search, StickyNote } from 'lucide-react'
import { statusName } from '../core/model/status'
import { db } from '../database/db'
import { isLive, taskKey } from '../core/model/plan'
import { requestBackup } from '../core/sync/backup'
import { Dialog, Kbd, ScrollArea } from '../ui'
import { APPROVALS, GITHUB, NAV, SETTINGS, UNSORTED } from './nav'
import { act, placeHref, projectHref } from './hooks'
import { navigate, setParam } from './router'
import { editSidebar } from './SidebarNav'
import { useUi } from './state'
import { useGoogle } from './google'
import { newProject } from '../features/projects/NewProject'
import { parseQuickAdd } from '../features/tasks/TaskRow'
import { useGoogleSearch } from '../features/google/search'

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
  const listRef = useRef<HTMLDivElement>(null)
  const google = useGoogle()

  const loaded = useLiveQuery(async () => {
    const [projects, tasks, milestones, notes, docs, snippets, statuses] = await Promise.all([
      db.projects.toArray(), db.tasks.toArray(), db.milestones.toArray(), db.notes.toArray(), db.docs.toArray(), db.snippets.toArray(), db.statuses.toArray(),
    ])
    const byId = new Map(projects.map(p => [p.id, p]))
    const go = (fn: () => void) => () => { close(); fn() }
    const where = (id: string | null) => (id ? byId.get(id)?.name : undefined)
    return [
      ...projects.filter(isLive).map(p => ({ id: p.id, label: p.name, hint: p.repo ?? p.key, icon: <FolderKanban size={14} />, group: 'Projects', run: go(() => navigate(projectHref(p))) })),
      ...tasks.filter(isLive).map(t => ({ id: t.id, label: t.title, hint: t.number ? `${taskKey(t, byId.get(t.projectId!))} · ${statusName(t, statuses)}` : 'Unsorted', icon: <CheckSquare size={14} />, group: 'Tasks', run: go(() => (t.projectId ? navigate(projectHref(t.projectId, 'tasks'), { task: t.id }) : navigate('inbox', { task: t.id }))) })),
      ...milestones.filter(isLive).map(m => ({ id: m.id, label: m.title, hint: where(m.projectId), icon: <Flag size={14} />, group: 'Milestones', run: go(() => navigate(projectHref(m.projectId, 'roadmap'), { milestone: m.id })) })),
      ...docs.filter(isLive).map(d => ({ id: d.id, label: d.title, hint: where(d.projectId) ?? 'Unsorted', icon: <FileText size={14} />, group: 'Docs', run: go(() => navigate(placeHref(d.projectId, 'docs', d.id))) })),
      ...notes.filter(n => isLive(n) && (n.title || n.body)).map(n => ({ id: n.id, label: n.kind === 'handoff' ? `Handoff: ${(n.taskId && tasks.find(t => t.id === n.taskId)?.title) || 'the whole project'}` : n.title || n.body.split('\n')[0].slice(0, 90), hint: where(n.projectId) ?? 'Unsorted', icon: n.kind === 'handoff' ? <ArrowRightLeft size={14} /> : <StickyNote size={14} />, group: 'Notes', run: go(() => navigate(placeHref(n.projectId, n.kind === 'handoff' && n.projectId ? 'handoff' : n.taskId ? 'tasks' : 'notes'), { note: n.id })) })),
      ...snippets.filter(isLive).map(s => ({ id: s.id, label: s.title, hint: `Copy ${s.language}`, icon: <Code2 size={14} />, group: 'Snippets', run: go(() => { navigator.clipboard.writeText(s.body).then(() => useUi.getState().toast({ text: `Copied “${s.title}”` })) }) })),
    ] as Item[]
  }, [])
  const records = loaded ?? []
  const fromGoogle = useGoogleSearch(google, q)

  const items = useMemo(() => {
    const go = (fn: () => void) => () => { close(); fn() }
    const term = q.trim().toLowerCase()
    const commands: Item[] = [
      ...(term ? [{ id: 'new-task', label: `Add “${parseQuickAdd(q).title}” to Unsorted`, icon: <Plus size={14} />, group: 'Commands', run: go(() => act('task.create', { ...parseQuickAdd(q).fields, title: parseQuickAdd(q).title })) }] : []),
      { id: 'new-project', label: 'New project…', icon: <Plus size={14} />, group: 'Commands', run: go(newProject) },
      { id: 'backup', label: 'Back up now', icon: <Archive size={14} />, group: 'Commands', run: go(() => requestBackup().then(r => useUi.getState().toast(r.ok ? { text: 'Backed up' } : { text: r.error, tone: 'error' }))) },
      { id: 'theme', label: 'Switch light and dark', icon: <Moon size={14} />, group: 'Commands', run: go(() => useUi.getState().setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')) },
      { id: 'edit-sidebar', label: 'Edit sidebar', hint: 'Groups, order, names', icon: <PanelLeft size={14} />, group: 'Commands', run: go(() => editSidebar()) },
      ...[...NAV.filter(n => !n.path.startsWith('google/') || google?.services.some(x => n.path === `google/${x}`)).map(n => (UNSORTED.includes(n) ? { ...n, label: `all ${n.label.toLowerCase()}` } : GITHUB.includes(n) ? { ...n, label: `GitHub ${n.label.toLowerCase()}` } : n)), APPROVALS, { path: 'activity', label: 'Activity' }, { path: 'trash', label: 'Trash' }, SETTINGS]
        .map(n => ({ id: `go-${n.path}`, label: `Go to ${n.label}`, icon: <ArrowRight size={14} />, group: 'Go to', run: go(() => navigate(n.path)) })),
    ]
    if (!term) return [...commands.filter(c => c.group !== 'Go to').slice(0, 4), ...commands.filter(c => c.group === 'Go to')]
    const score = (s: string) => { const i = s.toLowerCase().indexOf(term); return i < 0 ? -1 : i === 0 ? 2 : 1 }
    // Best group first (by its best match), then best matches within each group; adding a task always last.
    const scored = [...records, ...commands.slice(1)]
      .map(item => ({ item, s: Math.max(score(item.label), item.hint ? score(item.hint) - 1 : -1) }))
      .filter(x => x.s >= 0)
    const groupBest = new Map<string, number>()
    for (const x of scored) groupBest.set(x.item.group, Math.max(groupBest.get(x.item.group) ?? -1, x.s))
    const groupOrder = ['Projects', 'Tasks', 'Milestones', 'Docs', 'Notes', 'Snippets', 'Commands', 'Go to']
    scored.sort((a, b) => (groupBest.get(b.item.group)! - groupBest.get(a.item.group)!)
      || groupOrder.indexOf(a.item.group) - groupOrder.indexOf(b.item.group) || b.s - a.s)
    // Google's answers come later, after what DevFlow has itself; they never move what is already under the cursor.
    return [...scored.slice(0, 30).map(x => x.item), ...fromGoogle.found.map(f => ({ ...f, run: go(f.open) })), { ...commands[0], group: 'Create' }]
  }, [q, records, google, fromGoogle.found])

  useEffect(() => setIndex(0), [q])
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [index])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => Math.min(items.length - 1, i + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => Math.max(0, i - 1)) }
    // Until the index has loaded, Enter would only see "Add to Unsorted" and make a duplicate of what you searched for.
    if (e.key === 'Enter') { e.preventDefault(); if (loaded) items[index]?.run() }
  }

  let lastGroup = ''
  return (
    <div className="palette" onKeyDown={onKey}>
      <div className="palette-input">
        <Search size={16} className="faint" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search, or type something for Unsorted"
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
        {fromGoogle.searching && <p className="faint palette-note" role="status">Searching Google…</p>}
        {!items.length && <p className="muted" style={{ padding: 'var(--s-4)' }}>Nothing matches “{q}”.</p>}
      </ScrollArea>
    </div>
  )
}
