import React, { useState } from 'react'
import { createWorkspace, deleteWorkspace, type Workspace } from '@devflow/core/workspace/registry'
import { openWorkspace } from '@devflow/kit/workspace/workspace'
import { Button, Field, Input, WindowForm } from '@devflow/ui'

/** It opens at once. `made`: what the backend does with it before that. */
export function NewWorkspace({ tabs, close, about, made }: { tabs: React.ReactNode; close: () => void; about: string; made?: (ws: Workspace) => Promise<void> }) {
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
      try { await made?.(ws) } catch (err) { await deleteWorkspace(ws.id).catch(() => {}); throw err }
      close()
      await openWorkspace(ws.id)
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <WindowForm title="New workspace" name={name} onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Create and open</Button></>}>
      {tabs}
      <p className="win-about">{about}</p>
      <Field label="Name" required error={missing ? 'Name is required.' : undefined}>
        <Input value={name} placeholder="Work" autoFocus onChange={e => { setName(e.target.value); setMissing(false) }} />
      </Field>
      <Field label="Emoji" hint="Optional">
        <Input value={emoji} placeholder="The first letter of the name" onChange={e => setEmoji(e.target.value)} />
      </Field>
      {error && <p className="notice red" role="alert">{error}</p>}
    </WindowForm>
  )
}
