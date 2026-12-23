import React, { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowLeftRight, CalendarDays, CircleDot, Flag, GitCommitHorizontal, GitPullRequest, ListTodo, Mail, MessagesSquare, StickyNote, Tag, Workflow } from 'lucide-react'
import { closeWindow, findWindow, hasDraft, minimizeWindow, sideWindow, useWindows, windowKind } from '../ui/Windows'
import { GitHubDetail } from '../features/github/GitHubDetail'
import { CommitDetail, CompareDetail, ReleaseDetail } from '../features/github/details'
import { DiscussionDetail } from '../features/github/Discussions'
import { RunDetail } from '../features/github/Actions'
import { EventDetail } from '../features/google/Calendar'
import { MailDetail } from '../features/google/Mail'
import { NoteDetail } from '../features/notes/NoteDetail'
import { MilestoneDetail } from '../features/roadmap/MilestoneDetail'
import { TaskDetail } from '../features/tasks/TaskDetail'
import { dropParams, setParams, useRoute, type Route } from './router'
import { useMedia } from './hooks'
import { onPhone } from './surface'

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
  // The phone has a task to read; the others are windows to work in.
  if (onPhone()) return
  if (milestone) return { id: `milestone:${milestone}`, icon: <Flag size={16} />, address: { milestone }, content: <MilestoneDetail id={milestone} /> }
  // A repo's numbers only mean something on its project's pages.
  if (projectId && number) return {
    id: `${pr ? 'pr' : 'issue'}:${projectId}:${number}`, icon: pr ? <GitPullRequest size={16} /> : <CircleDot size={16} />, address: pr ? { pr } : { issue: number },
    content: <GitHubDetail projectId={projectId} kind={pr ? 'pr' : 'issue'} number={Number(number)} />,
  }
  const commit = of('commit'), compare = of('compare'), release = of('release')
  if (projectId && commit) return { id: `commit:${projectId}:${commit}`, icon: <GitCommitHorizontal size={16} />, address: { commit }, content: <CommitDetail projectId={projectId} sha={commit} /> }
  if (projectId && compare) return { id: `compare:${projectId}:${compare}`, icon: <ArrowLeftRight size={16} />, address: { compare }, content: <CompareDetail projectId={projectId} spec={compare} /> }
  const run = of('run')
  if (projectId && run) return { id: `run:${projectId}:${run}`, icon: <Workflow size={16} />, address: { run }, content: <RunDetail projectId={projectId} id={Number(run)} /> }
  const discussion = of('discussion')
  if (projectId && discussion) return { id: `discussion:${projectId}:${discussion}`, icon: <MessagesSquare size={16} />, address: { discussion }, content: <DiscussionDetail projectId={projectId} number={Number(discussion)} /> }
  if (projectId && release) return { id: `release:${projectId}:${release}`, icon: <Tag size={16} />, address: { release }, content: <ReleaseDetail projectId={projectId} tag={release} /> }
  if (event) return { id: `event:${event}`, icon: <CalendarDays size={16} />, address: { event, cal: of('cal') ?? 'primary' }, content: <EventDetail calendarId={of('cal') ?? 'primary'} id={event} /> }
  if (mail) return { id: `mail:${mail}`, icon: <Mail size={16} />, address: { mail }, content: <MailDetail id={mail} /> }
}
/** Opened from the address, kept between visits by its address and project: the same Route builds it again. */
const openDetail = windowKind('detail', ({ projectId, address }: { projectId?: string; address: Record<string, string> }) => {
  const d = detailOf({ path: projectId ? ['projects', projectId] : [], params: new URLSearchParams(address) } as Route)
  if (!d) throw new Error('Nothing to show')
  return { id: d.id, icon: d.icon, place: 'side', address: d.address, content: d.content }
})
const openNote = windowKind('note', ({ id, editing }: { id: string; editing?: boolean }) =>
  ({ id: `note:${id}`, icon: <StickyNote size={16} />, address: { note: id }, content: <NoteDetail id={id} editing={!!editing} /> }))
const projectOf = (route: Route) => route.path[0] === 'projects' ? route.path[1] : undefined

/** Windows whose address only means something on their project's pages. */
const PROJECT_SCOPED = /^(pr|issue|commit|compare|release|run|discussion):/
const NOTHING = { task: null, milestone: null, pr: null, issue: null, commit: null, compare: null, release: null, run: null, discussion: null, event: null, cal: null, mail: null }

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
      const onPage = !PROJECT_SCOPED.test(open.id) || page.startsWith(`projects/${open.id.split(':')[1]}`)
      if (id || page === was.page || covers) leave(open.id)
      // Another page, with nothing of its own to show: it comes along.
      else if (onPage) { before.current = { id: open.id, page }; setParams(open.address!, true) }
    }
    // On the phone every window covers the page.
    if (onPhone() && page !== was.page) useWindows.getState().list.forEach(w => { if (w.place === 'float' && !w.minimized && !w.closing) leave(w.id) })
    if (detail) openDetail({ projectId: PROJECT_SCOPED.test(detail.id) ? projectOf(route) : undefined, address: detail.address })
  }, [id, page])

  useEffect(() => {
    const now = sideWindow(useWindows.getState().list)
    if (now?.id === id) return
    if (now?.address) {
      if (!PROJECT_SCOPED.test(now.id) || page.startsWith(`projects/${now.id.split(':')[1]}`)) setParams({ ...NOTHING, ...now.address })
    } else if (detail) {
      // The phone's Back would open it again if closing it were a step of its own.
      if (onPhone()) return dropParams(Object.keys(detail.address))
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
    if (id && onPhone()) return
    if (id) openNote({ id: note!, editing: route.params.get('noteEdit') === '1' })
    // Back took it out of the address. Another page only drops the address: the window stays.
    else if (was.id && was.page === page && findWindow(was.id)?.minimized === false) leave(was.id)
  }, [id, page])
  useEffect(() => {
    if (id && findWindow(id)?.minimized !== false) setParams({ note: null, noteEdit: null })
  }, [open])
}
