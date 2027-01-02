import type { UiPart } from '@devflow/kit/registry/parts'
import { withSlot } from '@devflow/kit/registry/slots'
import { db } from '@devflow/core/database/db'

export const deploymentsUi: UiPart = {
  projectTabs: [{ module: 'deployments', path: 'deployments', load: withSlot(() => import('./Tab').then(m => m.DeploymentsTab), 'deployment') }],
  environmentUse: [{ module: 'deployments', used: async id => (await db.places.where('projectId').equals(id).toArray()).filter(p => !p.deletedAt).map(p => p.environment) }],
}
