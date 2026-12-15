import React, { useEffect, useRef, useState } from 'react'
import { Copy, ExternalLink, Github, KeyRound, LoaderCircle, RotateCcw } from 'lucide-react'
import { requestCode, signIn, waitForToken, type DeviceCode } from '../../core/github/auth'
import { GITHUB_CLIENT_ID } from '../../core/github/config'
import { setUpBackup, requestBackup } from '../../core/sync/backup'
import { setAuth, type GitHubAuth } from '../../core/session'
import { Button, Field, PasswordField } from '../../ui'
import logo from '../../image/logo-128.png'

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

  // Signed in: make or find the backup repo. App shows the rest as soon as that is stored.
  const prepare = async () => {
    setError(null)
    try {
      await setUpBackup()
      requestBackup().catch(() => {})
    } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => { if (auth) prepare() }, [auth?.login])

  const start = async () => {
    setBusy(true); setError(null)
    waiting.current?.abort()
    const abort = waiting.current = new AbortController()
    try {
      const c = await requestCode()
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

  return (
    <main className="signin">
      <div className="signin-card">
        <img src={logo} alt="" width={56} height={56} />
        {auth ? (
          <>
            <h1>{error ? 'The backup repo isn’t ready' : 'Setting up your backup'}</h1>
            {error ? <p className="notice red" role="alert">{error}</p>
              : <p className="signin-wait" role="status"><LoaderCircle size={16} className="spin" />Looking for <strong>devflow-backup</strong> on @{auth.login}…</p>}
            {error && <div className="signin-actions">
              <Button variant="primary" icon={<RotateCcw size={14} />} onClick={prepare}>Try again</Button>
              <Button variant="ghost" onClick={() => { setError(null); setAuth(null) }}>Use another account</Button>
            </div>}
          </>
        ) : code ? (
          <>
            <h1>Enter this code on GitHub</h1>
            <button type="button" className="device-code" aria-label={`Copy code ${code.userCode}`}
              onClick={() => navigator.clipboard.writeText(code.userCode).then(() => setCopied(true))}>{code.userCode}<Copy size={16} /></button>
            <p className="muted">{copied ? 'Copied. Paste it on the page that opens.' : 'Click the code to copy it.'}</p>
            <Button size="l" variant="primary" iconRight={<ExternalLink size={15} />}
              onClick={() => { navigator.clipboard.writeText(code.userCode).then(() => setCopied(true), () => {}); window.open(code.verificationUri, '_blank', 'noopener') }}>Copy and open GitHub</Button>
            <p className="signin-wait" role="status"><LoaderCircle size={14} className="spin" />Waiting for you to approve it there</p>
            <Button variant="ghost" size="s" onClick={back}>Back</Button>
          </>
        ) : (
          <>
            <h1>Plan your projects around their repos</h1>
            <p className="signin-lead">Roadmaps, tasks, notes and docs that follow your branches and pull requests, and that your AI agents can work in too.</p>
            {useToken ? (
              <form className="signin-token" onSubmit={paste}>
                <Field label="GitHub token" error={error} hint={<>A <a href={TOKEN_URL} target="_blank" rel="noreferrer">classic token with the repo scope</a> works best.</>}>
                  <PasswordField value={token} onChange={e => setToken(e.target.value)} placeholder="ghp_…" autoComplete="off" spellCheck={false} autoFocus />
                </Field>
                <Button type="submit" size="l" variant="primary" block loading={busy} disabled={!token.trim()}>Continue</Button>
                {GITHUB_CLIENT_ID && <Button variant="ghost" size="s" onClick={() => { setUseToken(false); setError(null) }}>Sign in with GitHub instead</Button>}
              </form>
            ) : (
              <>
                {error && <p className="notice red" role="alert">{error}</p>}
                <Button size="l" variant="primary" icon={<Github size={17} />} loading={busy} onClick={start}>Sign in with GitHub</Button>
                <Button variant="ghost" size="s" icon={<KeyRound size={13} />} onClick={() => { setUseToken(true); setError(null) }}>Use a token instead</Button>
              </>
            )}
            <ul className="signin-facts">
              <li>DevFlow creates a <strong>private repo</strong> on your account, <code>devflow-backup</code>, and keeps everything you write in it.</li>
              <li>Your sign-in stays in this browser. DevFlow has no server of its own.</li>
            </ul>
          </>
        )}
      </div>
    </main>
  )
}
