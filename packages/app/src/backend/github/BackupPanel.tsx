import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ExternalLink, MonitorSmartphone, RefreshCw, Timer, TriangleAlert } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { ago, plural, useLinkNow, useSharedWith } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { useBackup } from '../../layout/useBackup'
import { onPhone } from '@devflow/kit/routing/surface'
import { inTime, syncNow } from '@devflow/kit/workspace/syncNow'
import { Button, Select } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { NeedsYou } from '../shared/NeedsYou'
import { WORKSPACE_BRANCH } from '@devflow/backend/github/sync/findBackups'
import { getSyncMinutes, setSyncMinutes, SYNC_CHOICES } from '@devflow/backend/github/sync/schedule'
import { RecentBackups, WaitingList } from './BackupLists'
import { changeBackupRepo } from './changeBackupRepo'

/** Settings → Backup: where it goes, when, what waits, and what needs the person. */
export function BackupPanel() {
  const config = useLiveQuery(() => db.backup.get('backup'), [])
  const { running, waiting, nextAt } = useBackup()
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => { getSyncMinutes().then(setMinutes) }, [])
  const [busy, run] = useBusy()
  if (!config) return null
  const url = `https://github.com/${config.owner}/${config.repo}`
  /** On a branch of a repo it shares with other workspaces. */
  const shared = config.branch.startsWith(WORKSPACE_BRANCH)
  return (
    <SetSection id="backup" title="Backup" description="Saved to a private GitHub repo of yours.">
      {config.paused === 'public' && <div className="notice red"><TriangleAlert size={15} /><div><strong>Backup is paused: the repo is public.</strong> Make it private under <a href={`${url}/settings`} target="_blank" rel="noreferrer">the repo’s settings</a>, then back up again. Earlier backups may have been seen.</div></div>}
      {config.lastError && !config.paused && <div className="notice red"><TriangleAlert size={15} /><div><strong>The last backup failed.</strong> {config.lastError} Nothing on this {onPhone() ? 'phone' : 'computer'} is lost.<div className="notice-actions"><Button size="s" disabled={busy || running} onClick={() => run(syncNow)}>Try again</Button><Button size="s" variant="ghost" disabled={busy || running} onClick={() => run(changeBackupRepo)}>Change repo</Button></div></div></div>}
      <SetGroup>
        <SetRow icon={<Archive size={16} />} title={<a className="set-link mono" href={shared ? `${url}/tree/${config.branch}` : url} target="_blank" rel="noreferrer">{config.owner}/{config.repo}<ExternalLink size={12} /></a>}
          hint={`${shared ? `On its own branch, ${config.branch}. ` : ''}${config.lastSyncAt ? `Backed up ${ago(config.lastSyncAt)}. ${waiting ? `Changes are waiting${nextAt === null ? '' : `, next sync ${inTime(nextAt)}`}.` : 'Nothing is waiting.'}` : 'Not backed up yet.'}`}>
          <Button size="s" variant="ghost" disabled={busy || running} onClick={() => run(changeBackupRepo)}>Change</Button>
          <Button size="s" icon={<RefreshCw size={13} className={busy || running ? 'spin' : ''} />} disabled={busy || running} onClick={() => run(syncNow)}>Sync now</Button>
        </SetRow>
        {minutes !== null && <SetRow id="sync-every" icon={<Timer size={16} />} title="Sync every" hint={onPhone() ? 'When something changed. In the background, Android decides.' : 'When something changed.'}>
          <Select size="s" searchable={false} label="Sync every" value={String(minutes)} options={SYNC_CHOICES.map(m => ({ value: String(m), label: m === 0 ? 'Every change' : m < 60 ? `${m} minutes` : m === 1440 ? 'Day' : plural(m / 60, 'hour') }))}
            onChange={v => { if (v === null) return; setMinutes(Number(v)); void setSyncMinutes(Number(v)) }} />
        </SetRow>}
      </SetGroup>
      <LinkedRow />
      <WaitingList waiting={waiting} nextAt={nextAt} />
      <NeedsYou />
      <RecentBackups config={config} />
    </SetSection>
  )
}

/** The other DevFlow on this computer: there at all, and in step. In the extension only once the app has been there. */
function LinkedRow() {
  const now = useLinkNow()
  const met = useSharedWith()
  const inApp = document.documentElement.dataset.platform === 'desktop'
  if (!inApp && !met && !now) return null
  const hint = now === 'on' ? 'Connected. Changes sync right away.'
    : now === 'old' ? `${inApp ? 'The extension' : 'The app'} is another version. Update both.`
      : inApp ? 'Not connected. Open Chrome, or reload the extension.' : 'Not open.'
  return <SetGroup title="On this computer"><SetRow on={now === 'on'} icon={<MonitorSmartphone size={16} />} title={inApp ? 'Chrome extension' : 'Desktop app'} hint={hint} /></SetGroup>
}
