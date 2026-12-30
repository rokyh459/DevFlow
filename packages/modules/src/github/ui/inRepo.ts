import { refreshRepo } from '@devflow/core/github/automation'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Project } from '@devflow/core/model/schemas'
import { cachedSnapshot } from '@devflow/core/github/cached'
import { inProject } from '@devflow/kit/forms/create'
import { useUi } from '@devflow/kit/data/state'

/** The project a new thing is for (inProject), with what is known of its repo; read first when nothing is. `write`: it needs an account that may push. */
export const inRepo = (what: string, then: (project: Project, snap: RepoSnapshot) => unknown, write = false) => inProject(what, async project => {
  const known = await cachedSnapshot(project.repo)
  if (!known) useUi.getState().toast({ text: `Reading ${project.repo}…` })
  const snap = known ?? await refreshRepo(project)
  if (write && !snap.canPush) return useUi.getState().toast({ text: `Your account can’t change ${project.repo}.`, tone: 'error' })
  await then(project, snap)
}, true)
