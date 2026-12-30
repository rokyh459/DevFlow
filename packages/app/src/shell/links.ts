import { useEffect } from 'react'
import { db } from '@devflow/core/database/db'
import { readLink } from '@devflow/core/model/links'
import { placeHref } from '@devflow/kit/data/hooks'
import { href, navigate, setParam } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'

/** Opens what a link in a text points at: a task or note beside the page it was in, a doc as a page. */
export async function openLink(link: string, replace = false) {
  const at = readLink(link)
  if (!at) return
  const task = at.kind === 'key' ? await taskByKey(at.id) : at.kind === 'task' ? await db.tasks.get(at.id) : undefined
  const found = task ?? (at.kind === 'doc' ? await db.docs.get(at.id) : at.kind === 'note' ? await db.notes.get(at.id) : undefined)
  if (!found || found.deletedAt) {
    useUi.getState().toast({ text: at.kind === 'key' ? `There is no task ${at.id} here.` : `That ${at.kind} ${found ? 'is in Trash' : 'isn’t here any more'}.`, tone: 'error' })
    if (replace) location.replace(href('home'))
    return
  }
  const kind = at.kind === 'key' ? 'task' : at.kind
  // Come to by its address (a new tab): there is no page under it yet.
  if (replace) return location.replace(kind === 'doc' ? href(placeHref(found.projectId, 'docs', found.id)) : href(placeHref(found.projectId, kind === 'task' ? 'tasks' : 'notes'), { [kind]: found.id }))
  if (kind === 'doc') navigate(placeHref(found.projectId, 'docs', found.id))
  else setParam(kind, found.id)
}

async function taskByKey(key: string) {
  const [, start, number] = /^(.+)-(\d+)$/.exec(key) ?? []
  const project = (await db.projects.toArray()).find(p => !p.deletedAt && p.key === start)
  return project && db.tasks.where('projectId').equals(project.id).filter(t => t.number === Number(number) && !t.deletedAt).first()
}

/** A click on such a link, wherever it is: in a rendered text, in an editor, or inside a doc's own shadow root. */
export function useLinkClicks() {
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.composedPath().find((x): x is HTMLAnchorElement => x instanceof HTMLAnchorElement)
      const link = a?.getAttribute('href')
      if (!link || !readLink(link)) return
      e.preventDefault()
      // Dragging over it to select its text isn't a click on it.
      if (!window.getSelection()?.toString()) void openLink(link)
    }
    window.addEventListener('click', on, true)
    return () => window.removeEventListener('click', on, true)
  }, [])
}

/** #/open/task/<id>, opened as a page of its own (a new tab): goes on to where it is. */
export function OpenLink() {
  useEffect(() => { void openLink(location.hash, true) }, [])
  return null
}
