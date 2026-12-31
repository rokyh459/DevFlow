import { db } from '@devflow/core/database/db'
import type { UiPart } from '@devflow/kit/registry/parts'

const list = () => import('./Notes').then(m => m.ProjectNotes)

export const notesUi: UiPart = {
  commands: { 'new.note': async () => { const [m, at] = await Promise.all([import('./NewNote'), import('@devflow/kit/forms/create')]); m.openNewNote(await at.openProjects(), at.projectHere()) } },
  projectTabs: [{ module: 'notes', path: 'notes', load: list, count: id => db.notes.where('projectId').equals(id).filter(n => !n.deletedAt && n.kind !== 'handoff').count() }],
  allPages: [{ module: 'notes', path: 'notes', load: () => list().then(List => ({ scope }) => <List project={null} scope={scope} />) }],
}
