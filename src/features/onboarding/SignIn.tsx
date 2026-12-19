import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, ExternalLink, Github, LoaderCircle, Lock, MonitorCheck, RotateCcw } from 'lucide-react'
import { requestCode, signIn, waitForToken, type DeviceCode } from '../../core/github/auth'
import { GITHUB_CLIENT_ID } from '../../core/github/config'
import { backupNames, findBackups, setUpBackup, requestBackup, type BackupMeta } from '../../core/sync/backup'
import { getAuth, getLocal, setAuth, setLocal, shareAuth, type GitHubAuth } from '../../core/session'
import { RESTORE_KEY, restoreWorkspace, type Workspace } from '../../core/workspace/registry'
import { currentWorkspace, DEFAULT_WORKSPACE, wsKey } from '../../core/workspace/scope'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { Button, Field, PasswordField } from '../../ui'
import logo from '../../image/logo-128.png'
import { TaskStory } from './TaskStory'
import './signin.css'

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo&description=DevFlow'

/** The first screen: nothing else opens until DevFlow has an account and a place to back up to. */
export function SignIn({ auth }: { auth: GitHubAuth | null }) {
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [useToken, setUseToken] = useState(!GITHUB_CLIENT_ID)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const waiting = useRef<AbortController | null>(null)
  useEffect(() => () => waiting.current?.abort(), [])

  const workspaces = useWorkspaces()
  const ws = useCurrentWorkspace()
  const many = (workspaces?.length ?? 0) > 1
  /** Backups on this account that no workspace here uses, offered to a new workspace (not the first). */
  const [restorable, setRestorable] = useState<{ fullName: string; meta: BackupMeta }[] | null>(null)
  // Signed in: make or find the backup repo. App shows the rest as soon as that is stored.
  const prepare = async (repo?: string) => {
    setError(null)
    try {
      await setUpBackup(undefined, repo)
      if (repo) await setLocal(wsKey(RESTORE_KEY), null)
      requestBackup().catch(() => {})
    } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => {
    if (!auth) return
    void (async () => {
      // A workspace restored from a backup knows its repo; the first workspace finds its own as before.
      const picked = await getLocal<string | null>(wsKey(RESTORE_KEY), null)
      if (picked || currentWorkspace() === DEFAULT_WORKSPACE) return prepare(picked ?? undefined)
      const found = await findBackups().catch(() => [])
      if (found.length) setRestorable(found)
      else await prepare()
    })()
  }, [auth?.login])
  const restore = async (b: { fullName: string; meta: BackupMeta }) => {
    setBusy(true)
    try { await restoreWorkspace(currentWorkspace(), b.fullName, b.meta.workspace ?? { id: DEFAULT_WORKSPACE, name: 'Personal' }) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  /** Other workspaces here and their GitHub accounts: one can be used again without signing in. */
  const [others, setOthers] = useState<{ ws: Workspace; auth: GitHubAuth }[]>([])
  useEffect(() => {
    if (!workspaces) return
    void Promise.all(workspaces.filter(w => w.id !== currentWorkspace()).map(async w => ({ ws: w, auth: await getAuth(w.id) })))
      .then(list => setOthers(list.filter((x): x is { ws: Workspace; auth: GitHubAuth } => !!x.auth && !list.slice(0, list.indexOf(x)).some(y => y.auth?.login === x.auth?.login))))
  }, [workspaces])

  const start = async () => {
    setBusy(true); setError(null)
    waiting.current?.abort()
    const abort = waiting.current = new AbortController()
    try {
      const c = await requestCode()
      setCopied(false)
      setCode(c)
      await waitForToken(c, abort.signal)
    } catch (e) {
      if (!abort.signal.aborted) { setCode(null); setError((e as Error).message) }
    } finally { if (waiting.current === abort) setBusy(false) }
  }
  const paste = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { await signIn(token, 'token') } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const back = () => { waiting.current?.abort(); setCode(null); setBusy(false) }

  const step = auth ? 'setup' : code ? 'code' : useToken ? 'token' : 'start'
  return (
    <main className="signin">
      <div className="signin-stage">
        {many && ws ? <p className="signin-brand"><WorkspaceMark ws={ws} size="l" />{ws.name}</p>
          : <p className="signin-brand"><img src={logo} alt="" width={32} height={32} />DevFlow</p>}
        <div className="signin-body" key={step}>
          {auth && restorable && !error ? (
            <>
              <h1>Start fresh, or restore a workspace?</h1>
              <p className="signin-lead">@{auth.login} has DevFlow backups that no workspace on this computer uses. Restore one to bring it here, with its projects, tasks and notes.</p>
              <div className="signin-choices">
                <button type="button" className="signin-choice" disabled={busy} onClick={() => { setRestorable(null); void prepare() }}>
                  <strong>Start {ws?.name ?? 'this workspace'} empty</strong><span>Backs up to a new private repo, {ws ? backupNames(ws)[0] : 'devflow-backup-…'}</span>
                </button>
                {restorable.map(b => (
                  <button key={b.fullName} type="button" className="signin-choice" disabled={busy} onClick={() => restore(b)}>
                    <strong>Restore {b.meta.workspace?.name ?? 'Personal'}</strong><span>From {b.fullName}</span>
                  </button>
                ))}
              </div>
            </>
          ) : auth ? (
            <>
              <h1>{error ? 'The backup repo isn’t ready' : 'Setting up your backup'}</h1>
              {error ? <p className="notice red" role="alert">{error}</p>
                : <p className="signin-wait" role="status"><LoaderCircle size={16} className="spin" /><span>Looking for <strong>{ws ? backupNames(ws)[0] : 'devflow-backup'}</strong> on @{auth.login}…</span></p>}
              {error && <div className="signin-actions">
                <Button size="l" variant="primary" icon={<RotateCcw size={15} />} onClick={() => prepare()}>Try again</Button>
                <Button size="l" variant="ghost" onClick={() => { setError(null); setAuth(null) }}>Use another account</Button>
              </div>}
            </>
          ) : code ? (
            <>
              <h1>Enter this code on GitHub</h1>
              <p className="signin-lead">GitHub asks to let DevFlow into your repos, private ones too. It needs that to follow your work and to keep the backup.</p>
              <div className="signin-go">
                <button type="button" className="device-code" data-copied={copied || undefined} aria-label={`Copy code ${code.userCode}`}
                  onClick={() => navigator.clipboard.writeText(code.userCode).then(() => setCopied(true))}>
                  <span>{code.userCode}</span><small>{copied ? <><Check size={14} />Copied</> : <><Copy size={14} />Copy</>}</small>
                </button>
                <Button size="l" variant="primary" block iconRight={<ExternalLink size={15} />}
                  onClick={() => { navigator.clipboard.writeText(code.userCode).then(() => setCopied(true), () => {}); window.open(code.verificationUri, '_blank', 'noopener') }}>Copy and open GitHub</Button>
              </div>
              <div className="signin-foot">
                <p className="signin-wait" role="status"><LoaderCircle size={14} className="spin" />Waiting for you to approve it there</p>
                <Button variant="ghost" size="s" onClick={back}>Back</Button>
              </div>
            </>
          ) : (
            <>
              <h1>Merge the pull request. The task is done.</h1>
              <p className="signin-lead">Roadmaps, tasks, notes and docs that follow your GitHub repos, for you and your AI agents.</p>
              {useToken ? (
                <form className="signin-go" onSubmit={paste}>
                  <Field label="GitHub token" error={error} hint={<>A <a href={TOKEN_URL} target="_blank" rel="noreferrer">classic token with the repo scope</a> works best.</>}>
                    <PasswordField value={token} onChange={e => setToken(e.target.value)} placeholder="ghp_…" autoComplete="off" spellCheck={false} autoFocus />
                  </Field>
                  <Button type="submit" size="l" variant="primary" block loading={busy} disabled={!token.trim()}>Continue</Button>
                  {GITHUB_CLIENT_ID && <Button variant="ghost" size="s" icon={<ArrowLeft size={14} />} onClick={() => { setUseToken(false); setError(null) }}>Sign in with GitHub instead</Button>}
                </form>
              ) : (
                <div className="signin-go">
                  {error && <p className="notice red" role="alert">{error}</p>}
                  <Button size="l" variant="primary" block icon={<Github size={18} />} loading={busy} onClick={start}>Sign in with GitHub</Button>
                  {others.map(o => (
                    <Button key={o.ws.id} size="l" block icon={<Github size={18} />} onClick={() => shareAuth(o.ws.id)}>Use @{o.auth.login}, as in {o.ws.name}</Button>
                  ))}
                  <Button variant="ghost" size="s" onClick={() => { setUseToken(true); setError(null) }}>Use a token instead</Button>
                  {many && <Button variant="ghost" size="s" icon={<ArrowLeft size={14} />} onClick={() => { const back = workspaces!.find(w => w.id !== currentWorkspace()); if (back) void openWorkspace(back.id) }}>Back to another workspace</Button>}
                </div>
              )}
              <ul className="signin-facts">
                <li><Lock size={15} /><span>Your work is saved in <strong>a private repo of yours</strong>, {ws ? backupNames(ws)[0] : 'devflow-backup'}, which DevFlow creates.{many ? ' Each workspace has its own, even on the same account.' : ''}</span></li>
                <li><MonitorCheck size={15} /><span>Your sign-in <strong>stays in this browser</strong>. DevFlow has no server.</span></li>
              </ul>
            </>
          )}
        </div>
      </div>
      <TaskStory />
    </main>
  )
}
