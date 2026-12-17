import React, { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { CalendarDays, CircleDot, Flag, GitPullRequest, ListTodo, Mail, StickyNote } from 'lucide-react'
import { closeWindow, findWindow, hasDraft, minimizeWindow, openWindow, sideWindow, useWindows } from '../ui/Windows'
import { GitHubDetail } from '../features/github/GitHubDetail'
import { EventDetail } from '../features/google/Calendar'
import { MailDetail } from '../features/google/Mail'
import { NoteDetail } from '../features/notes/NoteDetail'
import { MilestoneDetail } from '../features/roadmap/MilestoneDetail'
import { TaskDetail } from '../features/tasks/TaskDetail'
import { setParams, useRoute, type Route } from './router'
import { useMedia } from './hooks'

/**
 * The windows that have an address: a task, a milestone, an issue, a pull request, an event or a mail at the side of any
 * page (?task=<id>), and a note in a window (?note=<id>). The address opens them, so links, a reload and Back work;
 * closing or minimizing one takes it out of the address again.
 */
interface Detail { id: string; icon: ReactNode; address: Record<string, string>; content: ReactNode }

function detailOf({ path, params: p }: Route): Detail | undefined {
  const of = (kind: string) => p.get(kind)
  const projectId = path[0] === 'projects' ? path[1] : undefined
  const task = of('task'), milestone = of('milestone'), pr = of('pr'), number = pr ?? of('issue'), event = of('event'), mail = of('mail')
  if (task) return { id: `task:${task}`, icon: <ListTodo size={16} />, address: { task }, content: <TaskDetail id={task} /> }
  if (milestone) return { id: `milestone:${milestone}`, icon: <Flag size={16} />, address: { milestone }, content: <MilestoneDetail id={milestone} /> }
  // A repo's numbers only mean something on its project's pages.
  if (projectId && number) return {
    id: `${pr ? 'pr' : 'issue'}:${projectId}:${number}`, icon: pr ? <GitPullRequest size={16} /> : <CircleDot size={16} />, address: pr ? { pr } : { issue: number },
    content: <GitHubDetail projectId={projectId} kind={pr ? 'pr' : 'issue'} number={Number(number)} />,
  }
  if (event) return { id: `event:${event}`, icon: <CalendarDays size={16} />, address: { event, cal: of('cal') ?? 'primary' }, content: <EventDetail calendarId={of('cal') ?? 'primary'} id={event} /> }
  if (mail) return { id: `mail:${mail}`, icon: <Mail size={16} />, address: { mail }, content: <MailDetail id={mail} /> }
}
const NOTHING = { task: null, milestone: null, pr: null, issue: null, event: null, cal: null, mail: null }

/** The address moved on: close it, unless something in it isn't sent yet. */
const leave = (id: string) => { if (hasDraft(id)) minimizeWindow(id); else closeWindow(id) }

export function DetailWindows() {
  const route = useRoute()
  const page = route.path.join('/')
  const detail = detailOf(route)
  const id = detail?.id
  const side = useWindows(s => sideWindow(s.list)?.id)
  // Here a panel covers the page, so going somewhere else has to put it away.
  const covers = useMedia('(max-width: 56rem)')

  const before = useRef<{ id?: string; page: string }>({ page })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { id, page }
    const open = was.id !== id && was.id ? findWindow(was.id) : undefined
    if (open?.place === 'side' && !open.minimized) {
      const onPage = !/^(pr|issue):/.test(open.id) || page.startsWith(`projects/${open.id.split(':')[1]}`)
      if (id || page === was.page || covers) leave(open.id)
      // Another page, with nothing of its own to show: it comes along.
      else if (onPage) { before.current = { id: open.id, page }; setParams(open.address!, true) }
    }
    if (detail) openWindow(detail.content, { id: detail.id, icon: detail.icon, place: 'side', address: detail.address })
  }, [id, page])

  useEffect(() => {
    const now = sideWindow(useWindows.getState().list)
    if (now?.id === id) return
    if (now?.address) {
      if (!/^(pr|issue):/.test(now.id) || page.startsWith(`projects/${now.id.split(':')[1]}`)) setParams({ ...NOTHING, ...now.address })
    } else if (detail) {
      // Closed: whatever was under it in the address shows again. Minimized or popped out: nothing does.
      setParams(now || findWindow(detail.id) ? NOTHING : { ...Object.fromEntries(Object.keys(detail.address).map(k => [k, null])) })
    }
  }, [side])

  useNoteWindow(route)
  return null
}

/** Notes float, so several can be open. The address holds the one opened last. */
function useNoteWindow(route: Route) {
  const note = route.params.get('note')
  const page = route.path.join('/')
  const id = note ? `note:${note}` : null
  const open = useWindows(s => s.list.some(w => w.id === id && !w.minimized && !w.closing))
  const before = useRef({ id, page })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { id, page }
    if (id) openWindow(<NoteDetail id={note!} editing={route.params.get('noteEdit') === '1'} />, { id, icon: <StickyNote size={16} />, address: { note: note! } })
    // Back took it out of the address. Another page only drops the address: the window stays.
    else if (was.id && was.page === page && findWindow(was.id)?.minimized === false) leave(was.id)
  }, [id, page])
  useEffect(() => {
    if (id && findWindow(id)?.minimized !== false) setParams({ note: null, noteEdit: null })
  }, [open])
}
