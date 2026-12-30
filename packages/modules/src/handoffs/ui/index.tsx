import { currentHandoffs } from '@devflow/core/model/handoff'
import { db } from '@devflow/core/database/db'
import type { UiPart } from '@devflow/kit/registry/parts'

const code = () => import('./Handoffs')

/** How many wait for someone. */
async function waiting(projectId: string) {
  const [notes, tasks] = await Promise.all([db.notes.where('projectId').equals(projectId).filter(n => n.kind === 'handoff').toArray(), db.tasks.where('projectId').equals(projectId).toArray()])
  return currentHandoffs(notes, new Map(tasks.map(t => [t.id, t]))).length
}

export const handoffsUi: UiPart = {
  commands: { 'new.handoff': async () => (await import('@devflow/kit/forms/create')).inProject('Write a handoff', p => code().then(m => m.writeHandoff(p))) },
  projectTabs: [{ module: 'handoffs', path: 'handoff', load: () => code().then(m => m.Handoffs), count: waiting }],
}
