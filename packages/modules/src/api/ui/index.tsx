import type { UiPart } from '@devflow/kit/registry/parts'

const client = () => import('./ApiClient')

export const apiUi: UiPart = {
  pages: { api: () => client().then(m => m.ApiPage) },
  commands: { 'new.request': () => import('./start').then(m => m.newRequest()) },
  projectData: [{ module: 'api', value: 'api', label: 'API', load: () => client().then(m => m.ProjectApi) }],
}
