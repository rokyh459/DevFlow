import { COMMAND } from '@devflow/core/shortcuts/commands'
import { shows } from '@devflow/core/modules/flags'
import { moduleCommands } from '../registry/registry'
import { SEARCH } from '../registry/search'
import { undoLast } from '../data/hooks'
import { navigate } from '../routing/router'
import { openCreateList, openShortcuts } from './shortcuts'
import { useSidebar } from '../routing/sidebar'
import { editSidebar } from '../routing/useNavLayout'
import { useUi } from '../data/state'
import { syncNow } from '../workspace/syncNow'

/** What the commands that work anywhere do. Each form's code is loaded when it is asked for. */

const RUN: Record<string, () => unknown> = {
  search: () => SEARCH.current?.toggle(),
  create: openCreateList,
  undo: undoLast,
  sidebar: () => useSidebar.getState().toggle(),
  shortcuts: openShortcuts,
  'page.find': () => {
    const field = [...document.querySelectorAll<HTMLInputElement>('.page :is(.dt-search input, input[type="search"], input[aria-label^="Search"], input[aria-label^="Find"])')].find(x => x.offsetParent)
    if (field) { field.focus(); field.select() } else SEARCH.current?.open()
  },
  sync: syncNow,
  theme: () => useUi.getState().setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
  'edit-sidebar': () => { if (useSidebar.getState().collapsed) useSidebar.getState().toggle(); editSidebar() },

  'new.status': () => import('../layout/status').then(m => m.statusForm('task')),
  'new.workspace': () => import('../workspace/WorkspaceSwitcher').then(m => m.newWorkspace()),
}

export function run(id: string): unknown {
  if (!shows('commands', id)) return navigate('settings/modules')
  const does = moduleCommands[id] ?? RUN[id]
  if (does) return does()
  if (id.startsWith('go.')) return navigate(id.slice(3))
  if (id.startsWith('settings.')) return navigate(`settings/${id.slice(9)}`)
  // A page's own, and the page is gone.
  throw new Error(`“${COMMAND.get(id)?.label ?? id}” only works while its page is open.`)
}
