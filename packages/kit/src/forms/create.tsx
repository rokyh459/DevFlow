import { FolderKanban } from 'lucide-react'
import { getGoogle } from '@devflow/core/google/auth'
import { SERVICES, type GoogleService } from '@devflow/core/google/config'
import type { Project } from '@devflow/core/model/schemas'
import { liveOf } from '@devflow/core/records'
import { db } from '@devflow/core/database/db'
import { moduleCommands } from '../registry/registry'
import { openForm } from './FormDialog'
import { projectOptions } from './options'
import { navigate, routeNow } from '../routing/router'
import { useUi } from '../data/state'

/* What a new thing needs before its form can open, when it is made from anywhere: a project, its repo, a Google service. */

const toast = (text: string, label: string, run: () => void) => useUi.getState().toast({ text, action: { label, run } })

/** Asks for a new project; `repo`: owner/name of the GitHub repo it is about. */
export const newProject = (repo?: string) => void moduleCommands['new.project'](repo)

/** The projects that aren't done, in their order. */
export const openProjects = async () => (await liveOf('project')).filter(p => p.status !== 'Done').sort((a, b) => a.order - b.order)
/** The project whose pages are open. */
export const projectHere = () => { const { path } = routeNow(); return path[0] === 'projects' ? path[1] : undefined }

/** The project that is open, else the only one there is, else the one they choose. */
export async function inProject(what: string, then: (project: Project) => unknown, needsRepo = false) {
  const at = projectHere(), all = await liveOf('project')
  const fits = (p: Project) => !needsRepo || !!p.repo
  const open = all.find(p => p.id === at && fits(p))
  if (open) return void await then(open)
  const list = all.filter(p => p.status !== 'Done' && fits(p)).sort((a, b) => a.order - b.order)
  if (!list.length) return needsRepo && all.length ? toast(`${what} needs a project with a GitHub repo.`, 'See projects', () => navigate('projects'))
    : toast(`${what} goes in a project, and there is none yet.`, 'New project', () => newProject())
  if (list.length === 1) return void await then(list[0])
  openForm({
    title: what, icon: <FolderKanban size={16} />, submitLabel: 'Continue', fields: [{ key: 'id', label: 'Project', type: 'select', required: true, options: projectOptions(list) }],
    onSubmit: async ({ id }) => { await then(list.find(p => p.id === id)!) },
  })
}

/** Only with a Google service connected; else says where to connect it. */
export async function withGoogle(service: GoogleService, then: () => unknown) {
  if ((await getGoogle())?.services.includes(service)) return void await then()
  toast(`Connect ${SERVICES[service].label} first.`, 'Connect', () => navigate('settings/connections'))
}

/** A new folder in the project that is open, inside the folder that is, as the button on the page makes it. */
export const folderHere = () => inProject('New folder', async p => {
  const { path, params } = routeNow(), at = path[1] === p.id ? params.get('folder') : null
  ;(await import('../folders/Folders')).newFolder(p, (at && await db.folders.get(at)) || null)
})
