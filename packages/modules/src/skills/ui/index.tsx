import type { UiPart } from '@devflow/kit/registry/parts'

export const skillsUi: UiPart = {
  pages: { skills: () => import('./Skills').then(m => m.Skills) },
  commands: { 'new.skill': () => import('./forms').then(m => m.addSkill()) },
  search: [{ module: 'skills', load: () => import('./search').then(m => m.skillEntries) }],
}
