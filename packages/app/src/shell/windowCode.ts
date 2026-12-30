import { moduleWindows } from '@devflow/kit/registry/registry'

/**
 * Where each kind of window (windowKind) is, for those open last time: most of them are in code that is only loaded when it is
 * needed, and a window whose code isn't there can't be put back. packages/app/test/window-code.test.ts checks that none is missing.
 */
export const windowCode = (): Record<string, () => Promise<unknown>> => ({
  detail: () => import('./DetailWindows'),
  note: () => import('./DetailWindows'),
  'note-tasks': () => import('@devflow/kit/notes/NoteTasks'),
  ...moduleWindows,
})
