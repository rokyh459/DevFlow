import React, { useEffect, useState } from 'react'
import { Check, Copy, Download } from 'lucide-react'
import { LEAST_LENGTH, masterProblem } from '@devflow/core/secrets/strength'
import { Button, Checkbox, Field, Input } from '@devflow/ui'
import { copySecret } from './copy'
import { Gate } from './Gate'
import { NOT_OURS, SecretInput, Strength } from './SecretField'

export interface Made { recovery: string; keep(): Promise<void> }

/** A new master password, typed twice; then its recovery key, which has to be written down before anything is kept. */
export function NewPassword({ make, done, label, children, same, framed }: {
  make: (password: string) => Promise<Made>; done?: () => void
  /** On the button that ends it. */
  label: string
  /** Asked first, such as the password there is now. */
  children?: React.ReactNode
  /** Only a new recovery key: the password stays this one. */
  same?: string
  /** On a page, where no window says what it is. */
  framed?: boolean
}) {
  const [one, setOne] = useState(''), [two, setTwo] = useState(''), [made, setMade] = useState<Made | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [left, setLeft] = useState(false), match = !!two && one === two
  useEffect(() => { if (same) make(same).then(setMade, (e: Error) => setError(e.message)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (made) {
    const key = <RecoveryKey made={made} label={label} done={done} framed={framed} />
    return framed ? <Gate title="Your recovery key" about={ONCE}>{key}</Gate> : key
  }
  if (same) return error ? <p className="notice red" role="alert">{error}</p> : <p className="faint" role="status">Making a new key…</p>
  const next = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const problem = await masterProblem(one) ?? (one === two ? null : 'The two aren’t the same.')
      if (problem) setError(problem)
      else setMade(await make(one))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const form = (
    <form className="pw-gate" onSubmit={e => void next(e)}>
      {children}
      <div><Field label="New master password"><SecretInput autoFocus={!children} aria-description={`${LEAST_LENGTH} characters or more`} value={one}
        onChange={e => { setOne(e.target.value); setError('') }} /></Field>
        <Strength value={one} known={['devflow']} least={LEAST_LENGTH} /></div>
      <Field label="The same again" error={left && two && !match ? 'Not the same as above' : undefined}>
        <SecretInput value={two} onFocus={() => setLeft(false)} onBlur={() => setLeft(true)} onChange={e => { setTwo(e.target.value); setError('') }}
          trailing={match ? <Check size={16} className="pw-ok" role="img" aria-label="The same" /> : undefined} /></Field>
      {error && <p className="notice red" role="alert">{error}</p>}
      <Button type="submit" variant="primary" loading={busy} disabled={one.length < LEAST_LENGTH || !match}>Next</Button>
    </form>
  )
  return framed ? <Gate title="Set a master password" about="It opens everything here. Nobody can reset it.">{form}</Gate> : form
}

const ASKED = 2, ONCE = 'The only other way in if you forget the password. It is shown just this once.'
/** Its last groups are typed back: a key that was only clicked away is no help later. */
function RecoveryKey({ made, label, done, framed }: { made: Made; label: string; done?: () => void; framed?: boolean }) {
  const parts = made.recovery.split('-'), [typed, setTyped] = useState(''), [safe, setSafe] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const clean = (s: string) => s.toUpperCase().replace(/[^A-Z\d]/g, '')
  const save = () => {
    const url = URL.createObjectURL(new Blob([`DevFlow Passwords, recovery key\n\n${parts.join('-')}\n`], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: 'devflow-recovery-key.txt' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const finish = async (e: React.FormEvent) => {
    e.preventDefault()
    if (clean(typed) !== clean(parts.slice(-ASKED).join(''))) return setError('That isn’t how it ends.')
    setBusy(true)
    try { await made.keep(); done?.() } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  return (
    <form className="pw-gate" onSubmit={e => void finish(e)}>
      {!framed && <p>{ONCE}</p>}
      <output className="pw-recovery" data-secret aria-label="Recovery key">{parts.map((p, i) => <span key={i}>{p}</span>)}</output>
      <div className="pw-pair">
        <Button size="s" icon={<Copy size={13} />} onClick={() => void copySecret('Recovery key', parts.join('-'))}>Copy</Button>
        <Button size="s" icon={<Download size={13} />} onClick={save}>Download</Button>
      </div>
      <Field label={`Its last ${ASKED} groups`} error={error || undefined}><Input {...NOT_OURS} className="pw-mono" value={typed} onChange={e => { setTyped(e.target.value); setError('') }} /></Field>
      <Checkbox checked={safe} onChange={setSafe} label="I keep it somewhere safe, outside DevFlow" />
      <Button type="submit" variant="primary" loading={busy} disabled={!typed.trim() || !safe}>{label}</Button>
    </form>
  )
}
