import { FolderKanban } from 'lucide-react'
import { refreshRepo } from '../core/github/automation'
import type { RepoSnapshot } from '../core/github/repo'
import { getGoogle } from '../core/google/auth'
import { SERVICES, type GoogleService } from '../core/google/config'
import type { Project } from '../core/model/schemas'
import { db } from '../database/db'
import { openForm } from './FormDialog'
import { projectOptions } from './options'
import { navigate, routeNow } from './router'
import { useUi } from './state'

/* What a new thing needs before its form can open, when it is made from anywhere: a project, its repo, a Google service. */

const toast = (text: string, label: string, run: () => void) => useUi.getState().toast({ text, action: { label, run } })

/** The projects that aren't done, in their order. */
export const openProjects = async () => (await db.projects.toArray()).filter(p => !p.deletedAt && p.status !== 'Done').sort((a, b) => a.order - b.order)
/** The project whose pages are open. */
export const projectHere = () => { const { path } = routeNow(); return path[0] === 'projects' ? path[1] : undefined }

/** The project that is open, else the only one there is, else the one they choose. */
export async function inProject(what: string, then: (project: Project) => unknown, needsRepo = false) {
  const at = projectHere(), all = (await db.projects.toArray()).filter(p => !p.deletedAt)
  const fits = (p: Project) => !needsRepo || !!p.repo
  const open = all.find(p => p.id === at && fits(p))
  if (open) return void await then(open)
  const list = all.filter(p => p.status !== 'Done' && fits(p)).sort((a, b) => a.order - b.order)
  if (!list.length) return needsRepo && all.length ? toast(`${what} needs a project with a GitHub repo.`, 'See projects', () => navigate('projects'))
    : toast(`${what} goes in a project, and there is none yet.`, 'New project', () => void import('../features/projects/NewProject').then(m => m.newProject()))
  if (list.length === 1) return void await then(list[0])
  openForm({
    title: what, icon: <FolderKanban size={16} />, submitLabel: 'Continue', fields: [{ key: 'id', label: 'Project', type: 'select', required: true, options: projectOptions(list) }],
    onSubmit: async ({ id }) => { await then(list.find(p => p.id === id)!) },
  })
}

/** The same, with what is known of its repo; read first when nothing is. `write`: it needs an account that may push. */
export const inRepo = (what: string, then: (project: Project, snap: RepoSnapshot) => unknown, write = false) => inProject(what, async project => {
  const known = (await db.repoCache.toArray()).find(s => s.repo.toLowerCase() === project.repo!.toLowerCase())
  if (!known) useUi.getState().toast({ text: `Reading ${project.repo}…` })
  const snap = known ?? await refreshRepo(project)
  if (write && !snap.canPush) return useUi.getState().toast({ text: `Your account can’t change ${project.repo}.`, tone: 'error' })
  await then(project, snap)
}, true)

/** Only with a Google service connected; else says where to connect it. */
export async function withGoogle(service: GoogleService, then: () => unknown) {
  if ((await getGoogle())?.services.includes(service)) return void await then()
  toast(`Connect ${SERVICES[service].label} first.`, 'Connect', () => navigate('settings/connections'))
}
