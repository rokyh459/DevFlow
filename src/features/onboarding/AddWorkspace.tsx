import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, CloudDownload, Copy, ExternalLink, Github, KeyRound, LoaderCircle, Plus, RotateCcw } from 'lucide-react'
import { identify, requestCode, waitForToken, type DeviceCode } from '../../core/github/auth'
import { GITHUB_CLIENT_ID } from '../../core/github/config'
import { findBackups, WORKSPACE_BRANCH, type FoundBackup } from '../../core/sync/backup'
import { bringIn, clientFor, fill, nameOf, newestOf, type Account } from '../../core/sync/bring'
import { getAuth, type GitHubAuth } from '../../core/session'
import { createWorkspace, listWorkspaces, type Workspace } from '../../core/workspace/registry'
import { openWorkspace } from '../../app/workspace'
import { useUi } from '../../app/state'
import { Button, CheckboxGroup, Field, Input, PasswordField, Segmented, WindowForm, openWindow } from '../../ui'
import { TOKEN_URL } from './token'
import './signin.css'

type How = 'new' | 'connect'
const listed = new Intl.ListFormat('en')

/** A window to add a workspace: a new, empty one, or one that is backed up on a GitHub account. */
export const addWorkspace = (how: How) => { openWindow(close => <AddWorkspace start={how} close={close} />, { icon: how === 'new' ? <Plus size={16} /> : <CloudDownload size={16} /> }) }

function AddWorkspace({ start, close }: { start: How; close: () => void }) {
  const [how, setHow] = useState(start)
  const tabs = <Segmented label="Which workspace" value={how} onChange={setHow} options={[{ value: 'new', label: 'New' }, { value: 'connect', label: 'Connect existing' }]} />
  return how === 'new' ? <NewWorkspace tabs={tabs} close={close} /> : <ConnectWorkspace tabs={tabs} close={close} />
}

/** It opens at once, on its own sign-in. */
function NewWorkspace({ tabs, close }: { tabs: React.ReactNode; close: () => void }) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!name.trim()) return setMissing(true)
    setBusy(true); setError(null)
    try {
      const ws = await createWorkspace({ name, logo: { emoji: emoji.trim() ? [...emoji.trim()].slice(0, 2).join('') : null } })
      close()
      await openWorkspace(ws.id)
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <WindowForm title="New workspace" name={name} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create and open</Button></>}>
      {tabs}
      <p className="win-about">A workspace has its own projects, GitHub and Google sign-ins and backup. It can use the same accounts as another one.</p>
      <Field label="Name" required error={missing ? 'Name is required.' : undefined}>
        <Input value={name} placeholder="Work" autoFocus onChange={e => { setName(e.target.value); setMissing(false) }} />
      </Field>
      <Field label="Emoji" hint="Optional. A picture and a colour can be set in its settings.">
        <Input value={emoji} placeholder="The first letter of the name" onChange={e => setEmoji(e.target.value)} />
      </Field>
      {error && <p className="notice red" role="alert">{error}</p>}
    </WindowForm>
  )
}

const keyOf = (b: FoundBackup) => `${b.fullName}#${b.branch}`

/** First the GitHub account it is on, signed in to if no workspace here uses it; then which of its workspaces. */
function ConnectWorkspace({ tabs, close }: { tabs: React.ReactNode; close: () => void }) {
  const [known, setKnown] = useState<{ ws: Workspace; auth: GitHubAuth }[]>([])
  const [account, setAccount] = useState<{ login: string; use: Account } | null>(null)
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [copied, setCopied] = useState(false)
  const [useToken, setUseToken] = useState(!GITHUB_CLIENT_ID)
  const [token, setToken] = useState('')
  const [found, setFound] = useState<FoundBackup[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('')
  const [error, setError] = useState<string | null>(null)
  const waiting = useRef<AbortController | null>(null)
  /** Goes up when another account is chosen: an answer about the one before it is too late. */
  const asked = useRef(0)
  useEffect(() => () => { waiting.current?.abort(); asked.current++ }, [])
  useEffect(() => {
    void listWorkspaces().then(async list => {
      const all: { ws: Workspace; auth: GitHubAuth }[] = []
      for (const ws of list) { const auth = await getAuth(ws.id); if (auth && !all.some(a => a.auth.login === auth.login)) all.push({ ws, auth }) }
      setKnown(all)
    })
  }, [])

  const look = async (login: string, use: Account) => {
    const mine = ++asked.current
    setAccount({ login, use }); setFound(null); setError(null); setCode(null); setToken('')
    try {
      const list = newestOf(await findBackups(await clientFor(use)))
      if (mine !== asked.current) return
      setFound(list); setPicked(list.map(keyOf))
    } catch (e) { if (mine === asked.current) setError((e as Error).message) }
  }
  const back = () => { asked.current++; waiting.current?.abort(); setAccount(null); setFound(null); setCode(null); setBusy(false); setError(null); setUseToken(!GITHUB_CLIENT_ID) }

  const signIn = async () => {
    waiting.current?.abort()
    const abort = waiting.current = new AbortController()
    setBusy(true); setError(null)
    try {
      const c = await requestCode()
      if (abort.signal.aborted) return
      setCopied(false); setCode(c); setBusy(false)
      const auth = await waitForToken(c, abort.signal, undefined, undefined, identify)
      if (!abort.signal.aborted) await look(auth.login, { auth })
    } catch (e) { if (!abort.signal.aborted) { setCode(null); setError((e as Error).message) } } finally { if (!abort.signal.aborted) setBusy(false) }
  }
  const copy = () => navigator.clipboard.writeText(code!.userCode).then(() => setCopied(true), () => {})

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!account) {
      if (!useToken || !token.trim()) return
      setBusy(true); setError(null)
      const mine = ++asked.current
      try { const auth = await identify(token, 'token'); if (mine === asked.current) await look(auth.login, { auth }) } catch (err) { if (mine === asked.current) setError((err as Error).message) } finally { setBusy(false) }
      return
    }
    const chosen = found?.filter(b => picked.includes(keyOf(b))) ?? []
    if (!chosen.length) return
    setBusy(true); setError(null)
    const { toast } = useUi.getState()
    try {
      const added = await bringIn(chosen, account.use)
      const problem = await fill(added, (ws, n) => setStep(`Bringing in ${ws.name}…${added.length > 1 ? ` ${n} of ${added.length}` : ''}`))
      close()
      if (problem) toast({ text: `Connected, but not everything has arrived yet. ${problem}`, tone: 'error' })
      else toast({ text: `Connected ${listed.format(added.map(w => w.name))}.`, action: { label: `Open ${added[0].name}`, run: () => void openWorkspace(added[0].id) } })
    } catch (err) {
      setError((err as Error).message)
      // Some may have come in before it failed: what is left to choose from is looked up again when asked.
    } finally { setBusy(false); setStep('') }
  }

  const cancel = <Button variant="ghost" onClick={close}>{busy && account ? 'Close' : 'Cancel'}</Button>
  const other = <Button variant="ghost" icon={<ArrowLeft size={14} />} disabled={busy && !!account} onClick={back}>Another account</Button>
  const n = picked.length
  return (
    <WindowForm title="Connect a workspace" onSubmit={submit}
      footer={account ? <>{other}{found?.length ? <Button type="submit" variant="primary" loading={busy} disabled={!n}>{n > 1 ? `Connect ${n} workspaces` : 'Connect'}</Button> : cancel}</>
        : useToken && !code ? <>{cancel}<Button type="submit" variant="primary" loading={busy} disabled={!token.trim()}>Continue</Button></> : cancel}>
      {!account && !code && tabs}
      {account ? (
        found?.length ? <>
          <CheckboxGroup legend={`Workspaces on @${account.login}`} value={picked} onChange={v => { if (!busy) setPicked(v) }}
            options={found.map(b => ({ value: keyOf(b), label: nameOf(b), description: `${b.fullName}${b.branch.startsWith(WORKSPACE_BRANCH) ? `, ${b.branch}` : ''}` }))} />
          <p className="field-hint">They stay signed in as @{account.login} and back up there. Your other workspaces keep their own accounts.</p>
        </> : found ? <div role="status">
          <p><strong>No workspaces to connect on @{account.login}</strong></p>
          <p className="win-about">DevFlow looks in its private repos named devflow-backup…. Those already on this computer aren’t listed.</p>
        </div> : !error && <p className="signin-wait" role="status"><LoaderCircle size={16} className="spin" />Looking for workspaces on @{account.login}…</p>
      ) : code ? <>
        <p className="win-about">Enter this code on GitHub. GitHub signs in the account that is open in your browser, so switch to the one with the workspace there first.</p>
        <button type="button" className="device-code" data-copied={copied || undefined} aria-label={`Copy code ${code.userCode}`} onClick={copy}>
          <span>{code.userCode}</span><small>{copied ? <><Check size={14} />Copied</> : <><Copy size={14} />Copy</>}</small>
        </button>
        <Button variant="primary" block iconRight={<ExternalLink size={15} />} onClick={() => { void copy(); window.open(code.verificationUri, '_blank', 'noopener') }}>Copy and open GitHub</Button>
        <div className="signin-foot">
          <p className="signin-wait" role="status"><LoaderCircle size={14} className="spin" />Waiting for you to approve it there</p>
          <Button variant="ghost" size="s" onClick={back}>Back</Button>
        </div>
      </> : useToken ? <>
        <Field label="GitHub token" hint={<>Of the account that has the workspace. A <a href={TOKEN_URL} target="_blank" rel="noreferrer">classic token with the repo scope</a> works best.</>}>
          <PasswordField value={token} onChange={e => setToken(e.target.value)} placeholder="ghp_…" autoComplete="off" spellCheck={false} autoFocus />
        </Field>
        {GITHUB_CLIENT_ID && <Button variant="ghost" size="s" icon={<ArrowLeft size={14} />} onClick={back}>Choose an account instead</Button>}
      </> : <>
        <p className="win-about">Bring in a workspace you use on another computer or with another GitHub account. Which account is it on?</p>
        <div className="signin-choices">
          <button type="button" className="signin-choice" disabled={busy} onClick={signIn}>
            <strong><Github size={15} />Another GitHub account</strong><span>Sign in to it. It is used only for the workspaces you connect.</span>
          </button>
          {known.map(k => (
            <button key={k.ws.id} type="button" className="signin-choice" disabled={busy} onClick={() => look(k.auth.login, { from: k.ws.id })}>
              <strong><Github size={15} />@{k.auth.login}</strong><span>Signed in already, in {k.ws.name}</span>
            </button>
          ))}
        </div>
        <Button variant="ghost" size="s" icon={<KeyRound size={14} />} disabled={busy} onClick={() => { setUseToken(true); setError(null) }}>Use a token instead</Button>
      </>}
      {step && <p className="signin-wait" role="status"><LoaderCircle size={14} className="spin" />{step}</p>}
      {error && <p className="notice red" role="alert">{error}</p>}
      {error && account && !busy && <Button size="s" icon={<RotateCcw size={14} />} onClick={() => look(account.login, account.use)}>Look again</Button>}
    </WindowForm>
  )
}
