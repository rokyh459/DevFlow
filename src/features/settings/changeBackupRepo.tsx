import { Archive } from 'lucide-react'
import { db } from '../../database/db'
import { backupNames, backupRepos, joinBackup, newBackupRepo, requestBackup } from '../../core/sync/backup'
import { getWorkspace } from '../../core/workspace/registry'
import { currentWorkspace } from '../../core/workspace/scope'
import { openForm } from '../../app/FormDialog'
import { useUi } from '../../app/state'
import type { DropdownOption } from '../../ui'

const NEW = 'new', OTHER = 'other'
const REPO = /^[\w.-]+\/[\w.-]+$/

/**
 * Back this workspace up somewhere else: another of the account's DevFlow backup repos (on a branch of its own, so
 * nothing of the workspaces there changes), a new repo, or any private repo the account can write to. What is waiting
 * is backed up to the old repo first, and the old repo stays as it is. When that repo can't be backed up to any more
 * (deleted, public, no access), the person may change without it: everything here is sent to the new one anyway.
 */
export async function changeBackupRepo() {
  const config = await db.backup.get('backup')
  const ws = await getWorkspace(currentWorkspace())
  if (!config || !ws) return
  const current = `${config.owner}/${config.repo}`.toLowerCase()
  let unread = ''
  const repos = (await backupRepos().catch((e: Error) => { unread = e.message; return [] })).filter(r => r.fullName.toLowerCase() !== current)
  const options: DropdownOption[] = [
    ...repos.map(r => ({ value: r.fullName, label: r.fullName, description: r.own ? `${ws.name} was backed up there before: the two are put together.` : `On a branch of its own. ${r.workspaces.join(', ')} ${r.workspaces.length === 1 ? 'stays' : 'stay'} as before.` })),
    { value: NEW, label: 'A new private repo', description: `${backupNames(ws)[0]} or the next free name, for ${ws.name} alone` },
    { value: OTHER, label: 'Another repo…', description: 'A private repo of yours, named below' },
  ]
  const move = async (v: Record<string, string>, typed: string) => {
    const to = v.to === NEW ? await newBackupRepo() : await joinBackup(v.to === OTHER ? typed : v.to)
    requestBackup().catch(() => {})
    useUi.getState().toast({ text: `${ws.name} now backs up to ${to.fullName}${to.branch.startsWith('workspace/') ? `, on its branch ${to.branch}` : ''}. If you use it on other computers, change it there too.` })
  }
  openForm({
    title: 'Change the backup repo', icon: <Archive size={16} />,
    description: `${ws.name} backs up to ${config.owner}/${config.repo} now. Changes waiting are sent there first, and that repo is kept as it is.${unread ? ` Your other backup repos couldn’t be listed: ${unread}` : ''}`,
    fields: [
      { key: 'to', label: 'Back up to', type: 'select', options, required: true, initial: repos[0]?.fullName ?? NEW },
      { key: 'repo', label: 'Repo', placeholder: 'owner/name', required: true, when: v => v.to === OTHER, hint: 'It must be private, and your account must be able to write to it.' },
    ],
    submitLabel: 'Change repo',
    onSubmit: async v => {
      const typed = v.repo?.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
      if (v.to === OTHER && !REPO.test(typed ?? '')) return 'Name the repo as owner/name.'
      if (v.to === OTHER && typed!.toLowerCase() === current) return `${ws.name} already backs up to ${typed}.`
      // Nothing waiting is left behind in the old repo's place.
      const last = await requestBackup().catch((e: Error) => ({ ok: false as const, error: e.message }))
      if (last.ok) return move(v, typed ?? '')
      openForm({
        title: 'Change without a last backup?', fields: [], submitLabel: 'Change anyway',
        description: `${last.error} Everything on this computer goes to the new repo. Only changes from your other computers that haven’t arrived here yet would be missing.`,
        onSubmit: () => move(v, typed ?? ''),
      })
    },
  })
}
