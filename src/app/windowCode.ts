/**
 * Where each kind of window (windowKind) is, for those open last time: most of them are in code that is only loaded when it is
 * needed, and a window whose code isn't there can't be put back. tests/window-code.test.ts checks that none is missing.
 */
export const WINDOW_CODE: Record<string, () => Promise<unknown>> = {
  detail: () => import('./DetailWindows'),
  note: () => import('./DetailWindows'),
  'note-tasks': () => import('../features/notes/NoteTasks'),
  'new-project': () => import('../features/projects/NewProject'),
  'make-task': () => import('../features/google/links-ui'),
  'event-form': () => import('../features/google/Calendar'),
  compose: () => import('../features/google/Compose'),
  snippet: () => import('../features/snippets/Snippets'),
  'db-server': () => import('../features/databases/ServerForm'),
  'plan-block': () => import('../features/routine/BlockForm'),
  routine: () => import('../features/routine/forms'),
  habit: () => import('../features/routine/forms'),
  'habit-history': () => import('../features/routine/forms'),
  'routine-template': () => import('../features/routine/Templates'),
  'routine-template-edit': () => import('../features/routine/Templates'),
}
