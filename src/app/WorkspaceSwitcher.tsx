import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronsUpDown, CloudDownload, Plus, Settings as SettingsIcon } from 'lucide-react'
import { currentWorkspace } from '../core/workspace/scope'
import { shared } from '../database/shared'
import { Menu, type MenuItem } from '../ui'
import logo from '../image/logo-48.png'
import { navigate } from './router'
import { openWorkspace, useWorkspaces } from './workspace'
import { WorkspaceMark } from './WorkspaceMark'

/** A new, empty workspace, or one that is backed up on GitHub already. */
const add = (how: 'new' | 'connect') => import('../features/onboarding/AddWorkspace').then(m => m.addWorkspace(how))
export const newWorkspace = () => add('new')
export const connectWorkspace = () => add('connect')

type Pick = { go: string } | 'new' | 'connect' | 'settings'

/**
 * The top of the sidebar: the workspace open here, and the way to the others. The menu always lists the workspaces,
 * the default included, and the button shows the one open here (DevFlow's own mark only until it has loaded).
 */
export function WorkspaceSwitcher({ rail }: { rail: boolean }) {
  const list = useWorkspaces()
  const here = currentWorkspace()
  const ws = list?.find(w => w.id === here)
  // Unread, per workspace, for the ones not open: what is waiting there.
  const unread = useLiveQuery(async () => {
    const counts = new Map<string, number>()
    await shared.notifications.where('read').equals(0).each(n => { if (!n.hidden) for (const id of n.workspaceIds) counts.set(id, (counts.get(id) ?? 0) + 1) })
    return counts
  }, []) ?? new Map<string, number>()
  const elsewhere = (list ?? []).filter(w => w.id !== here).reduce((n, w) => n + (unread.get(w.id) ?? 0), 0)

  const items: MenuItem<Pick>[] = [
    ...(list ?? []).map(w => ({
      value: { go: w.id }, label: w.name, icon: <WorkspaceMark ws={w} size="s" />, checked: w.id === here,
      hint: w.id !== here && unread.get(w.id) ? <span className="ws-unread">{unread.get(w.id)}</span> : undefined,
    })),
  ]
  return (
    <Menu<Pick> label="Workspaces" placement="bottom-start"
      items={[...(items.length ? [{ heading: 'Workspaces' }, ...items, 'divider' as const] : []),
        { value: 'new', label: 'New workspace…', icon: <Plus size={15} /> },
        { value: 'connect', label: 'Connect existing workspace…', icon: <CloudDownload size={15} /> },
        { value: 'settings', label: `${ws?.name ?? 'Workspace'} settings`, icon: <SettingsIcon size={15} /> }]}
      onPick={p => { if (p === 'new') void newWorkspace(); else if (p === 'connect') void connectWorkspace(); else if (p === 'settings') navigate('settings/workspace'); else void openWorkspace(p.go) }}
      trigger={t => (
        <button {...t} type="button" className="brand ws-switch" aria-label={`Workspace: ${ws ? ws.name : 'DevFlow'}. Switch or add one`}>
          {ws ? <WorkspaceMark ws={ws} size="l" /> : <img src={logo} alt="" />}
          <span className="ws-name">{ws ? ws.name : 'DevFlow'}</span>
          {!rail && <ChevronsUpDown size={14} className="ws-chevron" aria-hidden="true" />}
          {elsewhere > 0 && <span className="ws-dot" aria-label={`${elsewhere} unread in other workspaces`} />}
        </button>
      )} />
  )
}
