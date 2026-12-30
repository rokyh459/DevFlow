import type { UiPart } from '@devflow/kit/registry/parts'

export const captureUi: UiPart = {
  pages: { bug: () => import('./Bug').then(m => m.BugPage) },
}
