import { Archive } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { joinBackup, newBackupRepo } from '@devflow/backend/github/sync/backup'
import { backupNames, backupRepos } from '@devflow/backend/github/sync/findBackups'
import { requestBackup } from '@devflow/backend/shared/request'
import { getWorkspace } from '@devflow/core/workspace/registry'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { useUi } from '@devflow/kit/data/state'
import type { DropdownOption } from '@devflow/ui'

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
    ...repos.map(r => ({ value: r.fullName, label: r.fullName, description: r.own ? 'Merges with the backup already there.' : `On its own branch, next to ${r.workspaces.join(', ')}.` })),
    { value: NEW, label: 'A new private repo', description: `${backupNames(ws)[0]} or the next free name, for ${ws.name} alone` },
    { value: OTHER, label: 'Another repo…', description: 'Named below' },
  ]
  const move = async (v: Record<string, string>, typed: string) => {
    const to = v.to === NEW ? await newBackupRepo() : await joinBackup(v.to === OTHER ? typed : v.to)
    requestBackup().catch(() => {})
    useUi.getState().toast({ text: `${ws.name} now backs up to ${to.fullName}. Change it on your other computers too.` })
  }
  openForm({
    title: 'Change the backup repo', icon: <Archive size={16} />,
    description: `${config.owner}/${config.repo} is kept as it is.${unread ? ` Other backup repos couldn’t be listed: ${unread}` : ''}`,
    fields: [
      { key: 'to', label: 'Back up to', type: 'select', options, required: true, initial: repos[0]?.fullName ?? NEW },
      { key: 'repo', label: 'Repo', placeholder: 'owner/name', required: true, when: v => v.to === OTHER, hint: 'Must be private and writable by you.' },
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
        description: `${last.error} Changes from your other computers that haven’t arrived yet would be missing.`,
        onSubmit: () => move(v, typed ?? ''),
      })
    },
  })
}
