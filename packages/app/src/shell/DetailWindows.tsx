import { Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { StickyNote } from 'lucide-react'
import { closeWindow, findWindow, hasDraft, minimizeWindow, sideWindow, useWindows, windowKind } from '@devflow/ui/windows/store'
import { WindowPanel } from '@devflow/ui/windows/form'
import { NoteDetail } from '../notes/NoteDetail'
import { useSettingsWindow } from './settingsWindow'
import { dropParams, setParams, useRoute, type Route } from '@devflow/kit/routing/router'
import { useMedia } from '@devflow/kit/data/hooks'
import { onPhone } from '@devflow/kit/routing/surface'
import { lazyOf } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'

/**
 * The windows that have an address: a task, a milestone, an issue, a pull request, an event or a mail at the side of any
 * page (?task=<id>), and a note in a window (?note=<id>). The address opens them, so links, a reload and Back work;
 * closing or minimizing one takes it out of the address again.
 */
interface Detail { id: string; icon: ReactNode; address: Record<string, string>; content: ReactNode }

function detailOf({ path, params: p }: Route): Detail | undefined {
  const of = (kind: string) => p.get(kind)
  const projectId = path[0] === 'projects' ? path[1] : undefined
  // Those of the modules that are on: a task, an issue, an event. The phone has few of them: the others are windows to work in.
  for (const d of every('details')) {
    const at = of(d.param)
    if (!at || (d.project && !projectId) || (onPhone() && !d.phone)) continue
    const address = { [d.param]: at, ...Object.fromEntries(Object.entries(d.also ?? {}).map(([k, none]) => [k, of(k) ?? none])) }, Detail = lazyOf(d.load)
    return { id: d.project ? `${d.param}:${projectId}:${at}` : `${d.param}:${at}`, icon: <d.icon size={16} />, address, content: <Suspense fallback={<WindowPanel label={d.label}>{null}</WindowPanel>}><Detail id={at} address={address} projectId={projectId ?? ''} /></Suspense> }
  }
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
const projectScoped = (id: string) => every('details').some(d => d.project && id.startsWith(`${d.param}:`))
const nothing = () => (Object.fromEntries(every('details').flatMap(d => [d.param, ...Object.keys(d.also ?? {})]).map(k => [k, null])))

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
      const onPage = !projectScoped(open.id) || page.startsWith(`projects/${open.id.split(':')[1]}`)
      if (id || page === was.page || covers) leave(open.id)
      // Another page, with nothing of its own to show: it comes along.
      else if (onPage) { before.current = { id: open.id, page }; setParams(open.address!, true) }
    }
    // On the phone every window covers the page.
    if (onPhone() && page !== was.page) useWindows.getState().list.forEach(w => { if (w.place === 'float' && !w.minimized && !w.closing) leave(w.id) })
    if (detail) openDetail({ projectId: projectScoped(detail.id) ? projectOf(route) : undefined, address: detail.address })
  }, [id, page])

  useEffect(() => {
    const now = sideWindow(useWindows.getState().list)
    if (now?.id === id) return
    if (now?.address) {
      if (!projectScoped(now.id) || page.startsWith(`projects/${now.id.split(':')[1]}`)) setParams({ ...nothing(), ...now.address })
    } else if (detail) {
      // The phone's Back would open it again if closing it were a step of its own.
      if (onPhone()) return dropParams(Object.keys(detail.address))
      // Closed: whatever was under it in the address shows again. Minimized or popped out: nothing does.
      setParams(now || findWindow(detail.id) ? nothing() : { ...Object.fromEntries(Object.keys(detail.address).map(k => [k, null])) })
    }
  }, [side])

  useNoteWindow(route)
  useSettingsWindow(route)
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
