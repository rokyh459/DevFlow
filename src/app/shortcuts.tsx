import React, { useEffect } from 'react'
import { Keyboard } from 'lucide-react'
import { db } from '../database/db'
import { Kbd, openWindow, WindowPanel } from '../ui'
import { undoLast } from './hooks'
import { navigate, useRoute } from './router'

const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
const MOD = mac ? '⌘' : 'Ctrl'

const GROUPS: { title: string; keys: [string[], string][] }[] = [
  { title: 'Anywhere', keys: [
    [[MOD, 'K'], 'Search, or run a command'], [['/'], 'Search'], [['N'], 'New task'], [[MOD, 'Z'], 'Undo your last change'],
    [['T'], 'Today’s routine'],
    [['['], 'Collapse or show the sidebar'], [['?'], 'These shortcuts'], [['Esc'], 'Close or put away the window in front'],
  ] },
  { title: 'Today’s routine', keys: [
    [['↑', '↓'], 'The habit above or below'], [['Space'], 'Check it off'], [['←', '→'], 'The day before or after'],
  ] },
  { title: 'Adding a task', keys: [
    [['!high'], 'Priority: urgent, high, medium, low'], [['~s'], 'Size: xs, s, m, l, xl'], [['#label'], 'A label'], [['@KEY'], 'The project, by its key or name'],
    [['due:fri'], 'Due: today, tomorrow, a weekday, 3d, 2w or a date'], [['at:15:00'], 'The time it is due, also at:3pm'], [['every:week'], 'Repeats: day, week, 2w, month, year'],
  ] },
  { title: 'Writing', keys: [
    [['/'], 'Headings, lists and other blocks'], [['[['], 'Link to a task, doc or note'], [[MOD, 'Enter'], 'Save or add what you wrote'],
  ] },
]

/** Every key the app listens to, in a window. */
export const openShortcuts = () => openWindow(() => (
  <WindowPanel label="Keyboard shortcuts" width={460} className="shortcuts">
    {GROUPS.map(g => (
      <section key={g.title}>
        <h3>{g.title}</h3>
        <dl>{g.keys.map(([keys, what]) => <div key={what}><dt>{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</dt><dd>{what}</dd></div>)}</dl>
      </section>
    ))}
  </WindowPanel>
), { id: 'shortcuts', icon: <Keyboard size={16} /> })

/** N, T, ? and ⌘Z, where nothing is being typed and no menu or dialog has the keyboard. */
export function useShortcuts() {
  const route = useRoute()
  const projectId = route.path[0] === 'projects' ? route.path[1] : undefined
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.repeat) return
      const at = e.composedPath()[0] as HTMLElement
      if (at.closest?.('input, textarea, select, [contenteditable="true"], dialog, .menu, .popover-panel, [role="listbox"], .drawing-board')) return
      const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase()
      if (mod) {
        if (key === 'z' && !e.shiftKey && !document.querySelector('.drawing-board')) { e.preventDefault(); void undoLast() }
        return
      }
      if (e.key === '?') { e.preventDefault(); openShortcuts() }
      else if (key === 't' && !e.shiftKey) { e.preventDefault(); navigate('routine') }
      else if (key === 'n' && !e.shiftKey) {
        e.preventDefault()
        void Promise.all([import('../features/home/create'), db.projects.toArray()]).then(([m, all]) =>
          m.newTask(all.filter(p => !p.deletedAt && p.status !== 'Done').sort((a, b) => a.order - b.order), projectId))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [projectId])
}
