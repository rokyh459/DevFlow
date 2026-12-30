import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ExternalLink } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { SetRow } from '@devflow/ui/SettingRows'
import { WORKSPACE_BRANCH } from '@devflow/backend/github/sync/findBackups'

/** Among a workspace's accounts: the repo it backs up to. */
export function WorkspaceRows() {
  const backup = useLiveQuery(() => db.backup.get('backup'), [])
  if (!backup) return null
  return (
    <SetRow icon={<Archive size={16} />} title={<a className="set-link mono" href={`https://github.com/${backup.owner}/${backup.repo}`} target="_blank" rel="noreferrer">{backup.owner}/{backup.repo}<ExternalLink size={12} /></a>}
      hint={backup.branch.startsWith(WORKSPACE_BRANCH) ? `Branch ${backup.branch}` : 'Backup repo'} />
  )
}
