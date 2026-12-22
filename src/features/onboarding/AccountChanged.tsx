import React, { useEffect, useState } from 'react'
import type { BackupConfig } from '../../database/db'
import { canKeepBackup, keepBackup, newBackupRepo, requestBackup } from '../../core/sync/backup'
import { moveAuth, setAuth, type GitHubAuth } from '../../core/session'
import { createWorkspace, listWorkspaces } from '../../core/workspace/registry'
import { openWorkspace, useCurrentWorkspace } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { TaskStory } from './TaskStory'
import './signin.css'

/** A workspace for the account, under its name or the next free one. */
async function workspaceFor(login: string) {
  const taken = new Set((await listWorkspaces()).map(w => w.name.toLowerCase()))
  let name = login
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${login} ${n}`
  return createWorkspace({ name })
}

/**
 * Another GitHub account signed in than the one this workspace's backup belongs to. Its work may not be this
 * account's to have, so nothing is sent anywhere until the person says where it goes.
 */
export function AccountChanged({ auth, backup }: { auth: GitHubAuth; backup: BackupConfig }) {
  const ws = useCurrentWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [canKeep, setCanKeep] = useState(false)
  useEffect(() => {
    let live = true
    canKeepBackup().then(can => { if (live) setCanKeep(can) }, () => {})
    return () => { live = false }
  }, [auth.login])
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null)
    try { await fn() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const name = ws?.name ?? 'This workspace', repo = `${backup.owner}/${backup.repo}`, before = backup.account ?? backup.owner
  const sendNow = () => { requestBackup().catch(() => {}) }
  return (
    <main className="signin">
      <div className="signin-stage">
        <p className="signin-brand">{ws && <WorkspaceMark ws={ws} size="l" />}{name}</p>
        <div className="signin-body">
          <h1>You’re signed in with another account</h1>
          <p className="signin-lead">{name} backs up to <span className="mono">{repo}</span>, set up with @{before}. You’re now @{auth.login}. Everything in {name} is still on this computer, and nothing is sent until you choose.</p>
          {error && <p className="notice red" role="alert">{error}</p>}
          <div className="signin-choices">
            <button type="button" className="signin-choice" disabled={busy} onClick={() => act(() => setAuth(null))}>
              <strong>Go back to @{before}</strong><span>Signs out @{auth.login}, so you can sign in again. The backup goes on as before.</span>
            </button>
            <button type="button" className="signin-choice" disabled={busy} onClick={() => act(async () => { const next = await workspaceFor(auth.login); await moveAuth(next.id); await openWorkspace(next.id) })}>
              <strong>Open @{auth.login} as a separate workspace</strong><span>Keeps the two accounts’ work apart. {name} stays here, signed out until you sign in to it.</span>
            </button>
            <button type="button" className="signin-choice" disabled={busy} onClick={() => act(async () => { await newBackupRepo(); sendNow() })}>
              <strong>Move {name} to @{auth.login}</strong><span>Everything in it goes to a new private repo there. {repo} stays as it is.</span>
            </button>
            {canKeep && <button type="button" className="signin-choice" disabled={busy} onClick={() => act(async () => { await keepBackup(); sendNow() })}>
              <strong>Keep using {repo}</strong><span>@{auth.login} can write to it too.</span>
            </button>}
          </div>
        </div>
      </div>
      <TaskStory />
    </main>
  )
}
