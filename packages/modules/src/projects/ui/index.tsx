import type { UiPart } from '@devflow/kit/registry/parts'

export const projectsUi: UiPart = {
  pages: { projects: () => import('./Projects').then(m => m.Projects) },
  onePage: { projects: { load: () => import('./ProjectPage').then(m => m.ProjectPage), slots: ['projectHead', 'projectAside'] } },
  phonePages: { projects: () => import('./Reading').then(m => m.ProjectsReading), 'projects/*': () => import('./Reading').then(m => m.ProjectReading) },
  commands: {
    'new.project': repo => import('./NewProject').then(m => m.newProjectFrom(repo)),
    'new.folder': async () => (await import('@devflow/kit/forms/create')).folderHere(),
  },
  windows: {
    'new-project': () => import('./NewProject'),
  },
}
