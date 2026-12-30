import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronsUpDown, CloudDownload, Plus, Settings as SettingsIcon } from 'lucide-react'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { shared } from '@devflow/core/database/shared'
import { Menu, type MenuItem } from '@devflow/ui'
import logo from '@devflow/ui/logo/logo-48.png'
import { navigate } from '../routing/router'
import { addWorkspace, openWorkspace, useWorkspaces } from './workspace'
import { WorkspaceMark } from './WorkspaceMark'

export const newWorkspace = () => addWorkspace('new')
export const connectWorkspace = () => addWorkspace('connect')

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
