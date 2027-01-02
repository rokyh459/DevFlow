import React, { useEffect, useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { WrongPassword } from '@devflow/core/secrets/ring'
import { useNow } from '@devflow/kit/data/format'
import { Button, Field, openWindow, WindowForm } from '@devflow/ui'
import { useLock } from '../store/lock'
import { unlock, waitUntil } from '../store/master'
import { Gate } from './Gate'
import { SecretInput } from './SecretField'

export const said = (e: unknown) => (e instanceof WrongPassword ? e.message : `It couldn’t be opened: ${(e as Error).message}`)

/** Opens it with the master password, or with the recovery key. */
function useOpening() {
  const [text, setText] = useState(''), [recovery, setRecovery] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [until, setUntil] = useState(0), left = Math.ceil((until - useNow(1000)) / 1000)
  useEffect(() => { void waitUntil().then(setUntil) }, [error])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!text || busy) return
    setBusy(true); setError('')
    try { await unlock(recovery ? { recovery: text } : { password: text }) } catch (e) { setText(''); setError(said(e)) } finally { setBusy(false) }
  }
  return {
    submit,
    field: <Field key={String(recovery)} label={recovery ? 'Recovery key' : 'Master password'} error={left > 0 ? `Too many wrong tries. Try again in ${left} s.` : error || undefined}>
      <SecretInput autoFocus value={text} onChange={e => { setText(e.target.value); setError('') }} /></Field>,
    button: <Button type="submit" variant="primary" loading={busy} disabled={!text || left > 0}>Unlock</Button>,
    other: <button type="button" className="link-btn" onClick={() => { setRecovery(!recovery); setText(''); setError('') }}>
      {recovery ? 'Use the master password' : 'Use the recovery key'}</button>,
  }
}

/** In place of the page. */
export function Locked() {
  const { submit, field, button, other } = useOpening()
  return <Gate title="Passwords is locked"><form className="pw-gate" onSubmit={e => void submit(e)}>{field}{button}{other}</form></Gate>
}

/** Where only a part of the page is locked. */
export const openUnlock = () => openWindow(close => <Unlock close={close} />, { id: 'passwords-unlock', icon: <LockKeyhole size={16} />, private: true })
function Unlock({ close }: { close: () => void }) {
  const { submit, field, button, other } = useOpening(), open = useLock(s => !!s.keys)
  useEffect(() => { if (open) close() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return <WindowForm title="Unlock Passwords" onSubmit={e => void submit(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>{button}</>}>{field}<div>{other}</div></WindowForm>
}
