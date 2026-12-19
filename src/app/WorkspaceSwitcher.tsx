import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronsUpDown, Plus, Settings as SettingsIcon } from 'lucide-react'
import { createWorkspace } from '../core/workspace/registry'
import { currentWorkspace } from '../core/workspace/scope'
import { shared } from '../database/shared'
import { Menu, type MenuItem } from '../ui'
import logo from '../image/logo-48.png'
import { openForm } from './FormDialog'
import { navigate } from './router'
import { openWorkspace, useWorkspaces } from './workspace'
import { WorkspaceMark } from './WorkspaceMark'

/** A new, empty workspace: it opens at once, on its own sign-in. */
export function newWorkspace() {
  openForm({
    title: 'New workspace', icon: <Plus size={16} />,
    description: 'A workspace has its own projects, GitHub and Google sign-ins and backup repo. It can use the same accounts as another one; its backup is a repo of its own.',
    fields: [
      { key: 'name', label: 'Name', required: true, placeholder: 'Work' },
      { key: 'emoji', label: 'Emoji', placeholder: 'The first letter of the name', hint: 'Optional. A picture and a colour can be set in its settings.' },
    ],
    submitLabel: 'Create and open',
    onSubmit: async v => {
      const ws = await createWorkspace({ name: v.name, logo: { emoji: v.emoji?.trim() ? [...v.emoji.trim()].slice(0, 2).join('') : null } })
      await openWorkspace(ws.id)
    },
  })
}

type Pick = { go: string } | 'new' | 'settings'

/**
 * The top of the sidebar: the workspace open here, and the way to the others. With one workspace it is DevFlow's
 * own mark, so nothing changes for someone who never makes a second.
 */
export function WorkspaceSwitcher({ rail }: { rail: boolean }) {
  const list = useWorkspaces()
  const here = currentWorkspace()
  const ws = list?.find(w => w.id === here)
  const many = (list?.length ?? 0) > 1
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
      items={[...(many ? [{ heading: 'Workspaces' }, ...items, 'divider' as const] : []),
        { value: 'new', label: 'New workspace…', icon: <Plus size={15} /> },
        { value: 'settings', label: many ? `${ws?.name ?? 'Workspace'} settings` : 'Workspace settings', icon: <SettingsIcon size={15} /> }]}
      onPick={p => { if (p === 'new') newWorkspace(); else if (p === 'settings') navigate('settings/workspace'); else void openWorkspace(p.go) }}
      trigger={t => (
        <button {...t} type="button" className="brand ws-switch" aria-label={`Workspace: ${many && ws ? ws.name : 'DevFlow'}. Switch or add one`}>
          {many && ws ? <WorkspaceMark ws={ws} size="l" /> : <img src={logo} alt="" />}
          <span className="ws-name">{many && ws ? ws.name : 'DevFlow'}</span>
          {!rail && <ChevronsUpDown size={14} className="ws-chevron" aria-hidden="true" />}
          {elsewhere > 0 && <span className="ws-dot" aria-label={`${elsewhere} unread in other workspaces`} />}
        </button>
      )} />
  )
}
