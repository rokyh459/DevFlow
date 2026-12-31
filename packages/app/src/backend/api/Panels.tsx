import React, { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Cloud, ExternalLink, Github, LogOut, RefreshCw, TriangleAlert } from 'lucide-react'
import { requestCode as githubCode, waitForToken, type DeviceCode } from '@devflow/core/github/auth'
import { setAuth } from '@devflow/core/session'
import { ago, plural, useAccount, useAuth } from '@devflow/kit/data/format'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { useBusy } from '@devflow/kit/data/hooks'
import { useBackup } from '../../layout/useBackup'
import { syncNow } from '@devflow/kit/workspace/syncNow'
import { db } from '@devflow/core/database/db'
import { Avatar, Button } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { NeedsYou } from '../shared/NeedsYou'
import { API_URL, getState } from '@devflow/backend/api/account'
import { signOutHere } from '@devflow/backend/api/connect'

/** Settings → Account: who is signed in, and the GitHub account that goes with the projects' repos. */
export function AccountPanel() {
  const account = useAccount()
  if (!account) return null
  return (
    <SetSection id="account" title="Account">
      <SetGroup>
        <SetRow icon={<Avatar login={account.login} url={account.avatarUrl} />} title={account.name || account.login} hint={account.name ? account.login : 'Signed in'}>
          <Button size="s" icon={<LogOut size={13} />} onClick={() => confirmAction('Sign out?', 'Syncing stops until you sign in again. Your work stays here and on the server.', 'Sign out', signOutHere)}>Sign out</Button>
        </SetRow>
        <GitHubRow />
      </SetGroup>
    </SetSection>
  )
}

function GitHubRow() {
  const auth = useAuth()
  const [code, setCode] = useState<DeviceCode | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const waiting = useRef<AbortController | null>(null)
  useEffect(() => () => waiting.current?.abort(), [])
  const start = async () => {
    const abort = waiting.current = new AbortController()
    setBusy(true); setError(null)
    try { const c = await githubCode(); setCode(c); await waitForToken(c, abort.signal) } catch (e) { if (!abort.signal.aborted) setError((e as Error).message) } finally { setCode(null); setBusy(false) }
  }
  return (
    <SetRow icon={<Github size={16} />} title={auth ? `@${auth.login}` : 'GitHub'} hint={error ?? (auth ? 'For the repos of your projects' : code ? <>Enter <strong className="mono">{code.userCode}</strong> on GitHub.</> : 'Not connected. Needed only for the repos of your projects.')}>
      {auth ? <Button size="s" onClick={() => void setAuth(null)}>Disconnect</Button>
        : code ? <Button size="s" variant="primary" iconRight={<ExternalLink size={13} />} onClick={() => { void navigator.clipboard.writeText(code.userCode).catch(() => {}); window.open(code.verificationUri, '_blank', 'noopener') }}>Copy and open GitHub</Button>
          : <Button size="s" loading={busy} onClick={() => void start()}>Connect</Button>}
    </SetRow>
  )
}

/** Settings → Backup: how it stands with the server, and what needs the person. */
export function SyncPanel() {
  const state = useLiveQuery(getState, []), waiting = useLiveQuery(() => db.outbox.count(), []) ?? 0
  const { running } = useBackup(), [busy, run] = useBusy()
  if (!state) return null
  return (
    <SetSection id="backup" title="Sync" description="Every change goes to the server a moment after you make it.">
      {state.error && <div className="notice red"><TriangleAlert size={15} /><div><strong>The last sync failed.</strong> {state.error} Nothing on this device is lost.</div></div>}
      <SetGroup>
        <SetRow icon={<Cloud size={16} />} title={new URL(API_URL).host} hint={`${state.at ? `Synced ${ago(state.at)}. ` : ''}${waiting ? `${plural(waiting, 'change')} waiting.` : 'Nothing is waiting.'}`}>
          <Button size="s" icon={<RefreshCw size={13} className={busy || running ? 'spin' : ''} />} disabled={busy || running} onClick={() => run(syncNow)}>Sync now</Button>
        </SetRow>
      </SetGroup>
      <NeedsYou refused="Changes that weren’t accepted" show="Show what it was" />
    </SetSection>
  )
}

/** Among a workspace's accounts: the server it is on. */
export function WorkspaceRows() {
  const state = useLiveQuery(getState, [])
  return state ? <SetRow icon={<Cloud size={16} />} title={new URL(API_URL).host} hint={state.account} /> : null
}
