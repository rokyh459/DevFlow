import React, { useRef } from 'react'
import { MoreHorizontal, Pencil, RotateCcw, Sheet, Trash2, Bell, BellOff } from 'lucide-react'
import { googleAct, useGoogle } from '@devflow/kit/google/google'
import { useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { downloadProjects } from '@devflow/kit/downloads/downloads'
import { downloadItem, pickedFormat, zipFormats } from '@devflow/kit/downloads/formats'
import { useUi } from '@devflow/kit/data/state'
import type { Project } from '@devflow/core/model/schemas'
import { Page } from '@devflow/kit/layout/Page'
import { ProjectMark } from '@devflow/kit/forms/options'
import { EditableText } from '@devflow/kit/forms/EditableText'
import { act, projectHref, useRecord } from '@devflow/kit/data/hooks'
import { confirmAction, openForm } from '@devflow/kit/forms/FormDialog'
import { href, navigate, useRoute } from '@devflow/kit/routing/router'
import { Button, EmptyState, Ghost, IconButton, Menu, TabNav } from '@devflow/ui'
import { changePrefs, usePrefs } from '@devflow/kit/data/notifyPrefs'
import { ActivityFeed } from '@devflow/kit/activity/Feed'
import { COLORS, Overview } from './Overview'
import { useProjectQuick } from '@devflow/kit/projects/quick'
import { useTabCounts } from './tabCounts'
import { inOrder, useTabOrder } from './tabOrder'
import { shows } from '@devflow/core/modules/flags'
import { lazyOf, Slot, warm } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'
import { ModuleOff } from '@devflow/kit/layout/TurnedOff'
import { STAND_IN } from '@devflow/kit/data/samples'
import { useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { refShown } from '@devflow/core/google/links'

const Loading = () => { useHoldSnapshot(true); return null }
const DataTab = React.lazy(() => import('./DataTab').then(m => ({ default: m.DataTab })))

const TABS = [['', 'Overview'], ['roadmap', 'Roadmap'], ['tasks', 'Tasks'], ['handoff', 'Handoff'], ['notes', 'Notes'], ['docs', 'Docs'], ['folder', 'Folder'],
  ['deployments', 'Deployments'], ['expenses', 'Expenses'], ['data', 'Data'], ['github', 'GitHub'], ['google', 'Google'], ['activity', 'Activity']] as const
const PATHS = TABS.map(([path]) => path), pathOf = (label: string) => TABS.find(t => t[1] === label)![0]

export function ProjectPage({ id }: { id: string }) {
  const found = useRecord('project', id)
  // Until it is here, the whole page with a stand-in for it, under the same head and tabs.
  const waiting = found === undefined, project = waiting ? STAND_IN.project[0] : found
  const route = useRoute()
  // Credentials had a tab of its own: links to it still work.
  const tab = route.path[2] === 'credentials' ? 'deployments' : route.path[2] ?? ''
  // The open folder stays open between Notes and Docs: they share the folders.
  const folder = tab === 'notes' || tab === 'docs' ? route.params.get('folder') : null
  const firstTab = useRef(tab) // it comes in with the page; the ones after it fade in on their own
  if (firstTab.current !== tab) firstTab.current = '-'
  const google = useGoogle(), seen = useTabCounts(id, google === undefined ? undefined : !!google)
  const linked = project?.google?.filter(r => r.kind !== 'file' && refShown(r)).length ?? 0
  const counts: Record<string, number | undefined> = { ...seen.counts, google: linked || undefined }
  const { kept, move } = useTabOrder()
  // The Data tab is there while a module has something for it, the Google tab Google is connected, or while the project still holds something from it.
  const isThere = (path: string) => (path === 'google' ? shows('commands', 'project.google') && (seen.google || linked > 0)
    : path === 'data' ? every('projectData').length > 0 : shows('commands', `project.${path || 'overview'}`))
  const tabs = inOrder(kept, PATHS).filter(isThere).map(path => TABS.find(t => t[0] === path)!)
  const own = every('projectTabs').find(t => t.path === tab), Own = own && lazyOf(own.load), One = own?.open && lazyOf(own.open)
  // What is likely opened next: a doc from the list.
  React.useEffect(() => { if (own?.open) warm(own.open) }, [own])
  // An old link to what is off.
  const off = (tab !== 'google' || !shows('commands', 'project.google')) && !tabs.some(([path]) => path === tab) && TABS.find(([path]) => path === tab)?.[1]
  const shown = !waiting && project && !project.deletedAt ? project : null
  useCommands({
    ...Object.fromEntries(tabs.map(([path]) => [`project.${path || 'overview'}`, () => navigate(projectHref(id, path))])),
    'project.edit': shown && (() => editProject(shown)),
  }, !!shown)
  if (!project || project.deletedAt) {
    return (
      <Page title="Project" crumbs={[{ label: 'Projects', href: href('projects') }]}>
        <EmptyState art={project ? 'trash' : 'missing'} title={project ? `${project.name} is in Trash` : 'This project doesn’t exist'}
          actions={project && <Button variant="primary" icon={<RotateCcw size={14} />} onClick={() => act('project.restore', { id })}>Restore it</Button>}>
          {project ? 'Restore it to open it again.' : 'It may have been deleted.'}
        </EmptyState>
      </Page>
    )
  }
  if (One && route.path[3]) return <React.Suspense fallback={<Loading />}><One project={project} id={route.path[3]} /></React.Suspense>
  return (
    <Page title={<Ghost on={waiting} quiet><ProjectMark project={project} size="m" /><EditableText fit className="page-title-edit" value={project.name} label="Project name" onSave={name => name && act('project.update', { id, name }, { quiet: true })} /></Ghost>}
      actions={<Ghost on={waiting} quiet><ProjectActions project={project} /></Ghost>}
      tabs={<TabNav fold waiting={seen.waiting} label="Project" onMove={(label, after) => move(PATHS, pathOf(label), after === null ? null : pathOf(after))}
        items={tabs.map(([path, label]) => ({ href: href(projectHref(id, path), { folder: path === 'notes' || path === 'docs' ? folder : null }), label, current: tab === path, count: counts[path] }))} />}>
      <div key={tab} className="tab-body" data-enter={firstTab.current !== tab || undefined}>
        <Ghost on={waiting}>{off ? <ModuleOff label={off} /> : Own ? <React.Suspense fallback={<Loading />}><Own project={project} /></React.Suspense>
          : tab === 'data' ? <React.Suspense fallback={<Loading />}><DataTab project={project} /></React.Suspense> : tab === 'activity' ? <ActivityFeed projectId={id} /> : <Overview project={project} />}</Ghost>
      </div>
    </Page>
  )
}

/** The project's tasks and milestones in a Google Sheet, then that Sheet, open here. */
async function exportSheet(project: Project) {
  useUi.getState().toast({ text: `Exporting ${project.name}…` })
  const r = await googleAct('sheets.export', { projectId: project.id })
  if (r) navigate(`google/docs/file/${r.spreadsheetId}`)
}

const editProject = (project: Project) => openForm({
  title: 'Edit project', submitLabel: 'Save', fields: [
    { key: 'logo', label: 'Logo', type: 'logo', initial: project.logo ?? '', preview: v => <ProjectMark size="m" project={{ key: project.key, color: v.color, logo: v.logo }} /> },
    { key: 'name', label: 'Name', required: true, initial: project.name },
    { key: 'goal', label: 'Goal', initial: project.goal, placeholder: 'What should it achieve?' },
    { key: 'description', label: 'About', type: 'textarea', initial: project.description, placeholder: 'Background, links, how to run it…', info: 'Shown on the overview. Markdown works.' },
    { key: 'color', label: 'Colour', type: 'color', initial: project.color ?? COLORS[0], swatches: COLORS },
  ],
  onSubmit: async values => { await act('project.update', { id: project.id, ...values, logo: values.logo || null }, { quiet: true }) },
})

function ProjectActions({ project }: { project: Project }) {
  const actions = every('projectActions')
  const google = useGoogle()
  const muted = usePrefs().mutedProjects.includes(project.id)
  const quick = useProjectQuick(project)
  return (
    <>
      <Slot name="projectHead" project={project} />
      <Menu label="Project actions" placement="bottom-end" items={[
        { value: 'edit', label: 'Edit project…', icon: <Pencil size={14} /> },
        ...quick.items,
        ...actions.map(a => { const Icon = a.icon(project); return { value: a.value, label: `${a.label(project)}…`, icon: <Icon size={14} /> } }),
        ...(google?.services.includes('docs') ? [{ value: 'sheets', label: 'Export to Google Sheets', icon: <Sheet size={14} /> }] : []),
        downloadItem(zipFormats(), 'Download project'),
        { value: 'mute', label: muted ? 'Unmute notifications' : 'Mute notifications', icon: muted ? <Bell size={14} /> : <BellOff size={14} /> },
        'divider',
        { value: 'trash', label: 'Move project to Trash…', icon: <Trash2 size={14} />, danger: true }]}
        onPick={v => quick.pick(v) ? undefined : v === 'mute' ? void changePrefs({ muteProject: { id: project.id, muted: !muted } }) : v === 'edit' ? editProject(project) : actions.some(a => a.value === v) ? void actions.find(a => a.value === v)!.run(project) : pickedFormat(v) !== null ? void downloadProjects(project.name, [project.id], ['tasks', 'notes', 'docs', 'snippets'], pickedFormat(v)!) : v === 'sheets' ? void exportSheet(project) : confirmAction(`Move ${project.name} to Trash?`, 'Everything in it goes to Trash. Nothing changes on GitHub.', 'Move to Trash',
          async () => { if (await act('project.delete', { id: project.id })) navigate('projects') })}
        trigger={p => <IconButton small label="Project actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
    </>
  )
}
