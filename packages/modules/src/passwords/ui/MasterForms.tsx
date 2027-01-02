import React, { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { Button, Field, WindowForm } from '@devflow/ui'
import { change, confirmMaster } from '../store/master'
import { useOthers } from './data'
import { said } from './Locked'
import { NewPassword } from './NewPassword'
import { openPrivate } from './Private'
import { SecretInput } from './SecretField'

const icon = <KeyRound size={16} />

/** Asks for the master password again, then goes on. */
export const askMaster = (title: string, go: (password: string) => unknown) => openPrivate(close => <Ask title={title} go={go} close={close} />, { icon })
function Ask({ title, go, close }: { title: string; go: (password: string) => unknown; close: () => void }) {
  const [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try { await confirmMaster(text); close(); await go(text) } catch (e) { setText(''); setError(said(e)); setBusy(false) }
  }
  return (
    <WindowForm title={title} onSubmit={e => void submit(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={!text}>Go on</Button></>}>
      <Field label="Master password" error={error || undefined}><SecretInput autoFocus value={text} onChange={e => { setText(e.target.value); setError('') }} /></Field>
    </WindowForm>
  )
}

export const openChange = () => askMaster('Change the master password', now =>
  openPrivate(close => <WindowForm title="Change the master password"><NewPassword label="Change it" make={next => change({ password: now }, next)} done={close} /></WindowForm>, { icon }))
/** Its old one stops working. The password stays, and everything is encrypted again with a new key. */
export const openRecovery = () => askMaster('New recovery key', now => openPrivate(close => <NewRecovery now={now} close={close} />, { icon }))
function NewRecovery({ now, close }: { now: string; close: () => void }) {
  return <WindowForm title="New recovery key"><NewPassword same={now} label="Use this one" make={next => change({ password: now }, next)} done={close} /></WindowForm>
}

/** Devices that each set a password before they knew of each other. */
export const openJoin = () => openPrivate(close => <Join close={close} />, { icon })
function Join({ close }: { close: () => void }) {
  const others = Math.max(1, useOthers()), [here, setHere] = useState(''), [there, setThere] = useState<string[]>([])
  return (
    <WindowForm title="Put them together">
      <NewPassword label="Put them together" make={next => change({ password: here }, next, there.filter(Boolean).map(password => ({ password })))} done={close}>
        <Field label="Master password of this device"><SecretInput autoFocus value={here} onChange={e => setHere(e.target.value)} /></Field>
        {Array.from({ length: others }, (_, i) => <Field key={i} label={others > 1 ? `Master password of other device ${i + 1}` : 'Master password of the other device'}>
          <SecretInput value={there[i] ?? ''} onChange={e => setThere(was => Array.from({ length: others }, (_, n) => (n === i ? e.target.value : was[n] ?? '')))} /></Field>)}
      </NewPassword>
    </WindowForm>
  )
}
