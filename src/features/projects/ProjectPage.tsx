import React, { useRef } from 'react'
import { ArrowLeftRight, Github, MoreHorizontal, Pencil, RefreshCw, RotateCcw, Sheet, Trash2, Bell, BellOff } from 'lucide-react'
import { googleAct, useGoogle } from '../../app/google'
import { ProjectGoogleTab } from '../google/ProjectGoogle'
import { useCommands } from '../../app/shortcuts'
import { downloadProjects } from '../../app/downloads'
import { downloadItem, pickedFormat, zipFormats } from '../../app/formats'
import { useUi } from '../../app/state'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { refreshRepo } from '../../core/github/automation'
import { currentHandoffs } from '../../core/model/handoff'
import type { Project } from '../../core/model/schemas'
import { Page, ProjectMark } from '../../app/Shell'
import { EditableText } from '../../app/EditableText'
import { act, projectHref, useBusy, useRecord, useRecords, useSnapshot } from '../../app/hooks'
import { confirmAction, openForm } from '../../app/FormDialog'
import { href, navigate, useRoute } from '../../app/router'
import { Button, EmptyState, Ghost, IconButton, Menu, TabNav } from '../../ui'
import { ProjectTasks } from '../tasks/Tasks'
import { Roadmap } from '../roadmap/Roadmap'
import { Handoffs } from '../handoffs/Handoffs'
import { changePrefs, usePrefs } from '../settings/Notifications'
import { ProjectNotes } from '../notes/Notes'
import { ProjectDocs } from '../docs/Docs'
import { DocPage } from '../docs/DocPage'
import { GitHubTab } from '../github/GitHubTab'
import { ActivityFeed } from '../activity/Activity'
import { connectRepo } from './NewProject'
import { COLORS, Overview } from './Overview'
import { useProjectQuick } from './quick'
import { useLinkedCount } from '../databases/links'
import { STAND_IN } from '../../app/samples'
import { useHoldSnapshot } from '../../app/snapshot'

const Loading = () => { useHoldSnapshot(true); return null }
const ProjectFolder = React.lazy(() => import('../local/ProjectFolder').then(m => ({ default: m.ProjectFolder })))
const ProjectData = React.lazy(() => import('../databases/ProjectData').then(m => ({ default: m.ProjectData })))

const TABS = [['', 'Overview'], ['roadmap', 'Roadmap'], ['tasks', 'Tasks'], ['handoff', 'Handoff'], ['notes', 'Notes'], ['docs', 'Docs'], ['folder', 'Folder'], ['data', 'Data'], ['github', 'GitHub'], ['google', 'Google'], ['activity', 'Activity']] as const

export function ProjectPage({ id }: { id: string }) {
  const found = useRecord('project', id)
  // Until it is here, the whole page with a stand-in for it, under the same head and tabs.
  const waiting = found === undefined, project = waiting ? STAND_IN.project[0] : found
  const route = useRoute()
  const tab = route.path[2] ?? ''
  // The open folder stays open between Notes and Docs: they share the folders.
  const folder = tab === 'notes' || tab === 'docs' ? route.params.get('folder') : null
  const firstTab = useRef(tab) // it comes in with the page; the ones after it fade in on their own
  if (firstTab.current !== tab) firstTab.current = '-'
  const open = useRecords('task', t => t.projectId === id && !t.parentId && t.status !== 'Done' && t.status !== 'Cancelled', [id])?.length
  const notes = useRecords('note', n => n.projectId === id && n.kind !== 'handoff', [id])?.length
  const handoffs = useLiveQuery(async () => {
    const list = await db.notes.where('projectId').equals(id).filter(n => n.kind === 'handoff').toArray()
    return currentHandoffs(list, new Map((await db.tasks.where('projectId').equals(id).toArray()).map(t => [t.id, t]))).length
  }, [id])
  const docs = useRecords('doc', d => d.projectId === id, [id])?.length
  const data = useLinkedCount(id)
  const google = useGoogle()
  const linked = project?.google?.filter(r => r.kind !== 'file').length ?? 0
  const counts: Record<string, number | undefined> = { tasks: open, handoff: handoffs, notes, docs, data: data || undefined, google: linked || undefined }
  // The Google tab is there once Google is connected, or while the project still holds something from it.
  const tabs = TABS.filter(([path]) => path !== 'google' || !!google || linked > 0)
  const shown = !waiting && project && !project.deletedAt ? project : null
  useCommands({
    ...Object.fromEntries(tabs.map(([path]) => [`project.${path || 'overview'}`, () => navigate(projectHref(id, path))])),
    'project.edit': shown && (() => editProject(shown)),
    'project.refresh': shown?.repo ? async () => { await refreshRepo(shown); useUi.getState().toast({ text: `Read ${shown.repo} again` }) } : null,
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
  if (tab === 'docs' && route.path[3]) return <DocPage project={project} id={route.path[3]} />
  return (
    <Page title={<Ghost on={waiting} quiet><ProjectMark project={project} size="m" /><EditableText fit className="page-title-edit" value={project.name} label="Project name" onSave={name => name && act('project.update', { id, name }, { quiet: true })} /></Ghost>}
      actions={<Ghost on={waiting} quiet><ProjectActions project={project} /></Ghost>}
      tabs={<TabNav fold label="Project" items={tabs.map(([path, label]) => ({ href: href(projectHref(id, path), { folder: path === 'notes' || path === 'docs' ? folder : null }), label, current: tab === path, count: counts[path] }))} />}>
      <div key={tab} className="tab-body" data-enter={firstTab.current !== tab || undefined}>
        <Ghost on={waiting}>{tab === 'roadmap' ? <Roadmap project={project} /> : tab === 'tasks' ? <ProjectTasks project={project} /> : tab === 'handoff' ? <Handoffs project={project} /> : tab === 'notes' ? <ProjectNotes project={project} />
          : tab === 'docs' ? <ProjectDocs project={project} /> : tab === 'folder' ? <React.Suspense fallback={<Loading />}><ProjectFolder project={project} /></React.Suspense> : tab === 'data' ? <React.Suspense fallback={<Loading />}><ProjectData project={project} /></React.Suspense> : tab === 'github' ? <GitHubTab project={project} /> : tab === 'google' ? <ProjectGoogleTab project={project} /> : tab === 'activity' ? <ActivityFeed projectId={id} /> : <Overview project={project} />}</Ghost>
      </div>
    </Page>
  )
}

/** The project's tasks and milestones in a Google Sheet, then that Sheet, open here. */
async function exportSheet(project: Project) {
  useUi.getState().toast({ text: `Exporting ${project.name}…` })
  const r = await googleAct<{ spreadsheetId: string }>('sheets.export', { projectId: project.id })
  if (r) navigate(`google/docs/file/${r.spreadsheetId}`)
}

const editProject = (project: Project) => openForm({
  title: 'Edit project', submitLabel: 'Save', fields: [
    { key: 'name', label: 'Name', required: true, initial: project.name },
    { key: 'goal', label: 'Goal', initial: project.goal, placeholder: 'What should it achieve?' },
    { key: 'description', label: 'About', type: 'textarea', initial: project.description, placeholder: 'Background, links, how to run it…', hint: 'Shown on the overview. Markdown works.' },
    { key: 'logo', label: 'Logo', type: 'logo', initial: project.logo ?? '', hint: 'PNG, JPG, WebP or SVG', preview: v => <ProjectMark size="m" project={{ key: project.key, color: v.color, logo: v.logo }} /> },
    { key: 'color', label: 'Colour', type: 'color', initial: project.color ?? COLORS[0], swatches: COLORS },
  ],
  onSubmit: async values => { await act('project.update', { id: project.id, ...values, logo: values.logo || null }, { quiet: true }) },
})

function ProjectActions({ project }: { project: Project }) {
  const snap = useSnapshot(project.repo)
  const [busy, run] = useBusy()
  const google = useGoogle()
  const muted = usePrefs().mutedProjects.includes(project.id)
  const quick = useProjectQuick(project)
  return (
    <>
      {project.repo && <IconButton small label={snap ? 'Check GitHub now' : 'Read the repo'} disabled={busy} onClick={() => run(() => refreshRepo(project))}><RefreshCw size={14} className={busy ? 'spin' : ''} /></IconButton>}
      <Menu label="Project actions" placement="bottom-end" items={[
        { value: 'edit', label: 'Edit project…', icon: <Pencil size={14} /> },
        ...quick.items,
        { value: 'repo', label: project.repo ? 'Connect a different repo…' : 'Connect a repo…', icon: project.repo ? <ArrowLeftRight size={14} /> : <Github size={14} /> },
        ...(google?.services.includes('docs') ? [{ value: 'sheets', label: 'Export to Google Sheets', icon: <Sheet size={14} /> }] : []),
        downloadItem(zipFormats(), 'Download project'),
        { value: 'mute', label: muted ? 'Unmute notifications' : 'Mute notifications', icon: muted ? <Bell size={14} /> : <BellOff size={14} /> },
        'divider',
        { value: 'trash', label: 'Move project to Trash…', icon: <Trash2 size={14} />, danger: true }]}
        onPick={v => quick.pick(v) ? undefined : v === 'mute' ? void changePrefs({ muteProject: { id: project.id, muted: !muted } }) : v === 'edit' ? editProject(project) : v === 'repo' ? connectRepo(project) : pickedFormat(v) !== null ? void downloadProjects(project.name, [project.id], ['tasks', 'notes', 'docs', 'snippets'], pickedFormat(v)!) : v === 'sheets' ? void exportSheet(project) : confirmAction(`Move ${project.name} to Trash?`, 'Everything in it goes to Trash. Nothing changes on GitHub.', 'Move to Trash',
          async () => { if (await act('project.delete', { id: project.id })) navigate('projects') })}
        trigger={p => <IconButton small label="Project actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
    </>
  )
}
