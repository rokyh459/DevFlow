import type { UiPart } from '@devflow/kit/registry/parts'

export const inspectUi: UiPart = {
  pages: { inspect: () => import('./Inspect').then(m => m.InspectPage) },
}
