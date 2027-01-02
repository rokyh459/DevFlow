import type { UiPart } from '@devflow/kit/registry/parts'
import { agentsUi } from '../agents/ui'
import { apiUi } from '../api/ui'
import { captureUi } from '../capture/ui'
import { dataUi } from '../data/ui'
import { deploymentsUi } from '../deployments/ui'
import { docsUi } from '../docs/ui'
import { githubUi } from '../github/ui'
import { googleUi } from '../google/ui'
import { handoffsUi } from '../handoffs/ui'
import { inspectUi } from '../inspect/ui'
import { localUi } from '../local/ui'
import { notesUi } from '../notes/ui'
import { passwordsUi } from '../passwords/ui'
import { projectsUi } from '../projects/ui'
import { roadmapUi } from '../roadmap/ui'
import { routineUi } from '../routine/ui'
import { expensesUi } from '../expenses/ui'
import { skillsUi } from '../skills/ui'
import { snippetsUi } from '../snippets/ui'
import { tasksUi } from '../tasks/ui'

/** What the modules give to the pages. Small: their code is loaded when it is asked for. The app registers them when it starts (app/mount.tsx). */
export const PARTS: UiPart[] = [
  projectsUi, tasksUi, roadmapUi, notesUi, docsUi, handoffsUi, deploymentsUi, routineUi, expensesUi, passwordsUi, snippetsUi, skillsUi,
  dataUi, apiUi, localUi, inspectUi, captureUi, agentsUi, githubUi, googleUi,
]
