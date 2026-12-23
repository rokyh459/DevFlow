import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Copy, ExternalLink, Github, LoaderCircle, Lock, MonitorCheck, RotateCcw } from 'lucide-react'
import { requestCode, signIn, waitForToken, type DeviceCode } from '../../core/github/auth'
import { GITHUB_CLIENT_ID } from '../../core/github/config'
import { backupNames, backupRepos, findBackups, joinBackup, newBackupRepo, setUpBackup, requestBackup, WORKSPACE_BRANCH, type BackupMeta } from '../../core/sync/backup'
import { getAuth, getLocal, setAuth, setLocal, shareAuth, type GitHubAuth } from '../../core/session'
import { RESTORE_KEY, restoreWorkspace, type Workspace } from '../../core/workspace/registry'
import { currentWorkspace, DEFAULT_WORKSPACE, wsKey } from '../../core/workspace/scope'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { onPhone } from '../../app/surface'
import { Button, Field, PasswordField } from '../../ui'
import { useHoldSnapshot } from '../../app/snapshot'
import logo from '../../image/logo-128.png'
import { TaskStory } from './TaskStory'
import './signin.css'

export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo&description=DevFlow'

const listed = new Intl.ListFormat('en')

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
  /**
   * For a new workspace (not the first) on an account that has DevFlow backup repos: where it backs up, one of them
   * (on a branch of its own) or a new repo; and the backups no workspace here uses, to restore one instead.
   */
  const [choice, setChoice] = useState<{ repos: { fullName: string; workspaces: string[]; own?: true }[]; restorable: { fullName: string; branch: string; meta: BackupMeta }[] } | null>(null)
  // Signed in: make or find the backup repo. App shows the rest as soon as that is stored.
  const again = useRef<() => Promise<void>>(async () => {})
  const prepare = async (how: { restore?: string; join?: string; fresh?: boolean } = {}) => {
    again.current = () => prepare(how)
    setError(null)
    try {
      if (how.join) await joinBackup(how.join)
      else if (how.fresh) await newBackupRepo()
      else await setUpBackup(undefined, how.restore)
      if (how.restore) await setLocal(wsKey(RESTORE_KEY), null)
      requestBackup().catch(() => {})
    } catch (e) { setError((e as Error).message); setChoice(null) }
  }
  const look = async () => {
    setError(null)
    try {
      // A workspace restored from a backup knows its repo; the first workspace finds its own as before.
      const picked = await getLocal<string | null>(wsKey(RESTORE_KEY), null)
      if (picked || currentWorkspace() === DEFAULT_WORKSPACE) return prepare({ restore: picked ?? undefined })
      // Not reached is not the same as none: a new repo made for that would be a second one.
      const [repos, restorable] = await Promise.all([backupRepos(), findBackups()])
      // No backup repo on the account yet: a new one, without asking.
      if (repos.length || restorable.length) setChoice({ repos, restorable })
      else await prepare()
    } catch (e) { again.current = look; setError((e as Error).message) }
  }
  useEffect(() => { if (auth) void look() }, [auth?.login])
  const restore = async (b: { fullName: string; branch: string; meta: BackupMeta }) => {
    setBusy(true)
    try { await restoreWorkspace(currentWorkspace(), `${b.fullName}#${b.branch}`, b.meta.workspace ?? { id: DEFAULT_WORKSPACE, name: 'Personal' }) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const pick = async (how: { join?: string; fresh?: boolean }) => { setBusy(true); await prepare(how); setBusy(false) }
  const name = ws?.name ?? 'this workspace'
  /** The name a new repo would get: the first one the account's backup repos don't have. */
  const taken = new Set([...choice?.repos ?? [], ...choice?.restorable ?? []].map(r => r.fullName.toLowerCase()))
  const newRepoName = ws ? backupNames(ws).find(n => !taken.has(`${auth?.login}/${n}`.toLowerCase())) ?? backupNames(ws)[0] : 'a repo'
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
  // After a reload the picture of the page before it stays up while the backup is looked for again, so the error or
  // the choice it showed doesn't flash "Setting up" first. The first step shows still; only later steps rise in.
  useHoldSnapshot(!!auth && !error && !choice)
  const first = useRef<string | null>(step)
  if (first.current !== step) first.current = null
  const settled = first.current === step
  return (
    <main className="signin">
      <div className="signin-stage">
        {many && ws ? <p className="signin-brand"><WorkspaceMark ws={ws} size="l" />{ws.name}</p>
          : <p className="signin-brand"><img src={logo} alt="" width={32} height={32} />DevFlow</p>}
        <div className="signin-body" key={step} data-still={settled || undefined}>
          {auth && choice && !error ? (
            <>
              <h1>Where should {name} be backed up?</h1>
              <p className="signin-lead">{choice.repos.length
                ? <>DevFlow keeps a copy of your work in a private GitHub repo. Use one you already have, or make a new one. Workspaces that share a repo are kept apart.</>
                : <>@{auth.login} has backups of workspaces that aren’t on this computer. Start {name} in a new repo, or bring one of those back.</>}</p>
              <div className="signin-choices">
                {choice.repos.map(r => (
                  <button key={r.fullName} type="button" className="signin-choice" disabled={busy} onClick={() => pick({ join: r.fullName })}>
                    <strong>Use {r.fullName}</strong><span>{r.own ? `${name} was backed up here before. It carries on from that backup.` : `Already holds ${listed.format(r.workspaces)}. ${r.workspaces.length === 1 ? 'It' : 'They'} won’t change.`}</span>
                  </button>
                ))}
                <button type="button" className="signin-choice" disabled={busy} onClick={() => pick({ fresh: true })}>
                  <strong>New private repo</strong><span>Creates {newRepoName}, only for {name}</span>
                </button>
              </div>
              {choice.restorable.length > 0 && <>
                <p className="signin-or">Or bring back a workspace you backed up before, with its projects, tasks and notes. It opens in place of {name}.</p>
                <div className="signin-choices">
                  {choice.restorable.map(b => (
                    <button key={`${b.fullName}#${b.branch}`} type="button" className="signin-choice" disabled={busy} onClick={() => restore(b)}>
                      <strong>Restore {b.meta.workspace?.name ?? 'Personal'}</strong><span>From {b.fullName}{b.branch.startsWith(WORKSPACE_BRANCH) ? `, ${b.branch}` : ''}</span>
                    </button>
                  ))}
                </div>
              </>}
            </>
          ) : auth ? (
            <>
              <h1>{error ? 'The backup repo isn’t ready' : 'Setting up your backup'}</h1>
              {error ? <p className="notice red" role="alert">{error}</p>
                : <p className="signin-wait" role="status"><LoaderCircle size={16} className="spin" /><span>Looking for <strong>{ws ? backupNames(ws)[0] : 'devflow-backup'}</strong> on @{auth.login}…</span></p>}
              {error && <div className="signin-actions">
                <Button size="l" variant="primary" icon={<RotateCcw size={15} />} onClick={() => again.current()}>Try again</Button>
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
                <li><MonitorCheck size={15} /><span>Your sign-in <strong>stays {onPhone() ? 'on this phone' : 'in this browser'}</strong>. DevFlow has no server.</span></li>
              </ul>
            </>
          )}
        </div>
      </div>
      <TaskStory />
    </main>
  )
}
