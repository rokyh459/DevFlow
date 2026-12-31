import type { UiPart } from '@devflow/kit/registry/parts'

export const agentsUi: UiPart = {
  settings: { agents: () => import('./AgentsPanel').then(m => m.AgentsPanel) },
}
