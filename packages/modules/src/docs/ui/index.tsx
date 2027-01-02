import { db } from '@devflow/core/database/db'
import type { UiPart } from '@devflow/kit/registry/parts'

const list = () => import('./Docs').then(m => m.ProjectDocs)

export const docsUi: UiPart = {
  settings: { docs: () => import('./Settings').then(m => m.DocsPanel) },
  settingsFind: [{ module: 'docs', items: [
    { id: 'docs-check', section: 'docs', label: 'Check for changes', find: 'files your docs listen to how often sync' },
    { id: 'docs-apply', section: 'docs', label: 'Apply changes automatically', find: 'files docs listen' },
    { id: 'docs-write', section: 'docs', label: 'Update files automatically', find: 'files docs listen write computer sync' },
    { id: 'docs-gone', section: 'docs', label: 'When a file is deleted', find: 'docs trash keep' },
  ] }],
  commands: {
    'new.doc': async () => { const [m, at] = await Promise.all([import('./NewDoc'), import('@devflow/kit/forms/create')]); m.newDoc(await at.openProjects(), at.projectHere()) },
    'new.review': async () => { const [m, at] = await Promise.all([import('./WeekReview'), import('@devflow/kit/forms/create')]); await m.openWeekReview(await at.openProjects(), at.projectHere()) },
  },
  corner: [{ module: 'docs.sources', load: () => import('./sources/Alert').then(m => m.SourceAlert) }],
  projectTabs: [{ module: 'docs', path: 'docs', load: list, open: () => import('./DocPage').then(m => m.DocPage), count: id => db.docs.where('projectId').equals(id).filter(d => !d.deletedAt).count() }],
  allPages: [{ module: 'docs', path: 'docs', load: () => list().then(List => ({ scope }) => <List project={null} scope={scope} />), open: () => import('./AllDocs').then(m => m.AllDocsDoc) }],
}
