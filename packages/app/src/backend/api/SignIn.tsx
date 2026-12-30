import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { LoaderCircle, MonitorCheck, RotateCcw, WifiOff } from 'lucide-react'
import logo from '@devflow/ui/logo/logo-128.png'
import { useAccount } from '@devflow/kit/data/format'
import { Button, Field, Input } from '@devflow/ui'
import { TaskStory } from '../shared/TaskStory'
import '../shared/signin.css'
import { getApiAuth, getState } from '@devflow/backend/api/account'
import { requestCode } from '@devflow/backend/api/client'
import { connectHere, notHere, signInHere, signOutHere } from '@devflow/backend/api/connect'
import type { ApiWorkspace } from '@devflow/backend/api/contract'

/** An email, the code sent to it, and which workspace this is. */
export function SignIn() {
  const account = useAccount(), state = useLiveQuery(async () => ({ now: await getState() }), [])
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<ApiWorkspace[] | null>(null)
  const run = async (what: () => Promise<unknown>) => { setBusy(true); setError(null); try { await what() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  const owner = state?.now?.account, another = !!account && !!owner && owner !== account.login

  /** With none on the server yet there is nothing to choose: this one goes there. */
  const look = () => run(async () => {
    const auth = await getApiAuth()
    if (!auth) return
    const found = await notHere(auth)
    if (found.length) setChoice(found); else await connectHere(null)
  })
  useEffect(() => { if (account && state && !state.now) void look() }, [account?.login, !!state, !!state?.now])

  const step = another ? 'another' : account ? (choice ? 'choose' : 'setup') : sent ? 'code' : 'email'
  return (
    <main className="signin">
      <div className="signin-stage">
        <p className="signin-brand"><img src={logo} alt="" width={32} height={32} />DevFlow</p>
        <div className="signin-body" key={step}>
          {step === 'another' && <>
            <h1>This workspace is {owner}’s</h1>
            <p className="signin-lead">You’re signed in as {account!.login}. Sign in as {owner} to go on here.</p>
            <div className="signin-go"><Button size="l" variant="primary" block loading={busy} onClick={() => run(signOutHere)}>Sign in as {owner}</Button></div>
          </>}
          {step === 'email' && <>
            <h1>Sign in to DevFlow</h1>
            <p className="signin-lead">We email you a code. No password, and no account to make first.</p>
            <form className="signin-go" onSubmit={e => { e.preventDefault(); void run(async () => { await requestCode(email.trim().toLowerCase()); setSent(true) }) }}>
              <Field label="Email" error={error}><Input type="email" autoComplete="email" inputMode="email" autoFocus value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" /></Field>
              <Button type="submit" size="l" variant="primary" block loading={busy} disabled={!/.@./.test(email.trim())}>Send code</Button>
            </form>
            <ul className="signin-facts">
              <li><WifiOff size={15} /><span>Works <strong>without a connection</strong>. Changes sync when you’re back.</span></li>
              <li><MonitorCheck size={15} /><span>Your sign-in <strong>stays on this device</strong>.</span></li>
            </ul>
          </>}
          {step === 'code' && <>
            <h1>Enter the code</h1>
            <p className="signin-lead">Sent to {email.trim()}.</p>
            <form className="signin-go" onSubmit={e => { e.preventDefault(); void run(() => signInHere(email, code)) }}>
              <Field label="Code" error={error}><Input inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={e => setCode(e.target.value)} /></Field>
              <Button type="submit" size="l" variant="primary" block loading={busy} disabled={!code.trim()}>Sign in</Button>
              <Button variant="ghost" size="s" onClick={() => { setSent(false); setCode(''); setError(null) }}>Use another email</Button>
            </form>
          </>}
          {step === 'setup' && <>
            <h1>{error ? 'Your workspace isn’t ready' : 'Setting up your workspace'}</h1>
            {error ? <p className="notice red" role="alert">{error}</p> : <p className="signin-wait" role="status"><LoaderCircle size={16} className="spin" />One moment…</p>}
            {error && <div className="signin-actions">
              <Button size="l" variant="primary" icon={<RotateCcw size={15} />} onClick={() => void look()}>Try again</Button>
              <Button size="l" variant="ghost" onClick={() => run(signOutHere)}>Use another account</Button>
            </div>}
          </>}
          {step === 'choose' && <>
            <h1>Which workspace?</h1>
            <p className="signin-lead">The others come along, each on its own.</p>
            {error && <p className="notice red" role="alert">{error}</p>}
            <div className="signin-choices">
              {choice!.map(w => <button key={w.id} type="button" className="signin-choice" disabled={busy} onClick={() => run(() => connectHere(w))}><strong>Open {w.name}</strong><span>{w.role === 'owner' ? 'Yours' : 'Shared with you'}</span></button>)}
              <button type="button" className="signin-choice" disabled={busy} onClick={() => run(() => connectHere(null))}><strong>New workspace</strong><span>Starts with what is on this device</span></button>
            </div>
          </>}
        </div>
      </div>
      <TaskStory />
    </main>
  )
}
