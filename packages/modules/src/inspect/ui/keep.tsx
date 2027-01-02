import React from 'react'
import { CheckSquare, Code, Copy, FileText, StickyNote } from 'lucide-react'
import { cleanUrl } from '@devflow/core/bug/report'
import { openPage } from '@devflow/core/pages'
import { isOn } from '@devflow/core/modules/flags'
import { liveOf } from '@devflow/core/records'
import { act, placeHref } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import { openForm, type FormField } from '@devflow/kit/forms/FormDialog'
import { projectOptions } from '@devflow/kit/forms/options'
import { projectOfSite, rememberSite } from '@devflow/kit/projects/siteProject'
import type { BulkAction } from '@devflow/ui'
import { hostOf } from './watch'

/** What can be made of what the panel shows, each only while its module is on. */
export const KINDS = [
  { id: 'task', module: 'tasks', label: 'Add task', icon: <CheckSquare size={15} /> },
  { id: 'note', module: 'notes', label: 'Add note', icon: <StickyNote size={15} /> },
  { id: 'doc', module: 'docs', label: 'Save as doc', icon: <FileText size={15} /> },
  { id: 'snippet', module: 'snippets', label: 'Save CSS', icon: <Code size={15} /> },
] as const
export type Kind = (typeof KINDS)[number]['id']
export const kindsNow = (some: readonly Kind[] = ['task', 'note', 'doc']) => KINDS.filter(k => some.includes(k.id) && isOn(k.module))

/** In the bar for ticked rows, before what can be made of them: there with every module off too. */
export const copyRows = <T,>(run: (rows: T[]) => void): BulkAction<T> => ({ id: 'copy', label: 'Copy', icon: <Copy size={15} />, run: (rows, clear) => { run(rows); clear() } })

interface Kept { title: string; text: string; url: string; /** Of a task. */ labels?: string[]; /** A PNG as a data URL, for a task. */ shot?: string | null }
/** Each gives the page it is on. */
const make = {
  task: async ({ title, text: about, url, labels, shot }: Kept, projectId: string | null) => {
    const file = { projectId, name: `${title.replace(/[^\p{L}\d ._-]/gu, '').trim().slice(0, 60) || 'Picture'}.png`, mime: 'image/png', data: shot?.split(',')[1], embed: true }
    const added = shot ? await act('doc.attach', file, { throws: true, quiet: true, undo: false }) : null, text = added ? `![Picture](file:${added.id})\n\n${about}` : about
    const task = await act('task.create', { title, projectId, description: text, sourceUrl: cleanUrl(url), labels }, { throws: true, quiet: true })
    return `${placeHref(projectId, 'tasks')}?task=${task!.id}`
  },
  note: async ({ title, text }: Kept, projectId: string | null) => {
    await act('note.create', { title, projectId, body: text }, { throws: true, quiet: true })
    return placeHref(projectId, 'notes')
  },
  doc: async ({ title, text }: Kept, projectId: string | null) => {
    const doc = await act('doc.create', { title, projectId, template: 'blank', format: 'md', body: text }, { throws: true, quiet: true })
    return placeHref(projectId, 'docs', doc!.id)
  },
  snippet: async ({ title, text }: Kept, projectId: string | null) => {
    await act('snippet.create', { title, projectId, language: 'css', body: text }, { throws: true, quiet: true })
    return 'snippets'
  },
}
const MADE = { task: 'Task added', note: 'Note added', doc: 'Doc saved', snippet: 'CSS saved' }

/** Asks for a title and a project, and leaves the panel where it is: what was made opens in DevFlow's own tab. */
export async function keep(kind: Kind, { title, text, url, labels, shot }: Kept) {
  const site = hostOf(url), projects = isOn('projects') ? await liveOf('project') : [], last = projectOfSite(site)
  const fields: FormField[] = [{ key: 'title', label: 'Title', required: true, initial: title }], initial = projects.find(p => p.id === last)?.id
  if (projects.length) fields.push({ key: 'projectId', label: 'Project', type: 'select', options: projectOptions(projects), placeholder: 'Unsorted', initial })
  const { label, icon } = KINDS.find(k => k.id === kind)!
  openForm({
    title: label, icon, submitLabel: label, fields,
    onSubmit: async v => {
      const projectId = v.projectId || null, page = await make[kind]({ title: v.title.trim(), text, url, labels, shot }, projectId)
      rememberSite(site, projectId)
      useUi.getState().toast({ text: MADE[kind], action: { label: 'Open', run: () => void openPage(page) } })
    },
  })
}
