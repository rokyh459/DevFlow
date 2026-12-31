import { Flag } from 'lucide-react'
import type { Project } from '@devflow/core/model/schemas'
import type { UiPart } from '@devflow/kit/registry/parts'

const code = () => import('./Roadmap')
const inProject = async (what: string, then: (p: Project) => unknown) => (await import('@devflow/kit/forms/create')).inProject(what, then)

export const roadmapUi: UiPart = {
  commands: {
    'new.phase': () => inProject('New phase', p => code().then(m => m.editPhase(p.id))),
    'new.milestone': () => inProject('New milestone', p => code().then(m => m.newMilestone(p))),
  },
  projectTabs: [{ module: 'roadmap', path: 'roadmap', load: () => code().then(m => m.Roadmap) }],
  details: [{ module: 'roadmap', param: 'milestone', label: 'Milestone details', icon: Flag, load: () => import('./MilestoneDetail').then(m => m.MilestoneDetail) }],
}
