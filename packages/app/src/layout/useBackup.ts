import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { backend } from '@devflow/backend'
import type { SyncState } from '@devflow/core/backend'
import { db } from '@devflow/core/database/db'
import { ago, plural, useNow } from '@devflow/kit/data/format'
import { inTime } from '@devflow/kit/workspace/syncNow'

export type BackupLook = { state: 'ok' | 'syncing' | 'attention' | 'error'; text: string; detail: string }
/** The backup's state in words, for the sidebar, the popup and Settings. */
export function useBackup(): BackupLook & SyncState {
  const status = useLiveQuery(() => backend.status(), [])
  const conflicts = useLiveQuery(() => db.conflicts.count(), []) ?? 0
  const [sync, setSync] = useState<SyncState>({ running: false, waiting: false, nextAt: null })
  const { running, waiting, nextAt } = sync
  useNow(30_000)
  useEffect(() => {
    const poll = () => backend.syncState().then(s => setSync(old => (old.running === s.running && old.waiting === s.waiting && old.nextAt === s.nextAt ? old : s)))
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [status?.at])
  const detail = status ? `${status.place} · ${waiting ? `changes waiting${nextAt === null ? '' : `, next sync ${inTime(nextAt)}`}` : 'nothing waiting'}` : 'Syncing isn’t set up yet'
  const look = (state: BackupLook['state'], text: string) => ({ state, text, detail, ...sync })
  if (!status) return look('attention', 'Not backed up')
  if (running) return look('syncing', 'Backing up…')
  if (status.paused) return look('error', 'Backup paused')
  if (status.error) return look('error', 'Backup failed')
  if (conflicts) return look('attention', `${plural(conflicts, 'conflict')} to settle`)
  return status.at ? look('ok', `Backed up ${ago(status.at)}`) : look('syncing', 'Waiting for first backup')
}
