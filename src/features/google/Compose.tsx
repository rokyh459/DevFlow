import React, { useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { googleAct } from '../../app/google'
import { useUi } from '../../app/state'
import { Button, Field, Input, Modal, TextArea } from '../../ui'

/** What a message starts from: nothing, an answer (`replyTo`, with the earlier text as `quote`), or a saved draft. */
export interface ComposeStart { to?: string; cc?: string; subject?: string; text?: string; quote?: string; replyTo?: string; draftId?: string; note?: string }

/** Who a list of addresses names that can't be one: "Ana <ana@example.com>, bo@example.com" is fine. */
export const badAddress = (list: string) => list.replace(/"[^"]*"/g, '').split(',').map(s => s.trim()).filter(Boolean).find(s => !/^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))

/** Write a message. Closing it keeps what was written as a Gmail draft, like Gmail does. */
export function Compose({ start, onClose }: { start: ComposeStart; onClose: () => void }) {
  const [v, setV] = useState({ to: start.to ?? '', cc: start.cc ?? '', subject: start.subject ?? '', text: start.text ?? '' })
  const [withCc, setWithCc] = useState(!!start.cc)
  const [quoting, setQuoting] = useState(true)
  const first = useRef(v)
  const draft = useRef(start.draftId ?? null)
  const [busy, setBusy] = useState<'send' | 'save' | null>(null)
  const [problem, setProblem] = useState<{ field: 'to' | 'cc' | 'all'; text: string } | null>(null)
  const set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setProblem(null) }
  const dirty = (Object.keys(v) as (keyof typeof v)[]).some(k => v[k] !== first.current[k])
  const save = async () => {
    const message = { to: v.to.trim(), subject: v.subject.trim(), text: v.text + (start.quote && quoting ? start.quote : ''), ...(v.cc.trim() ? { cc: v.cc.trim() } : {}) }
    const ok = draft.current
      ? await googleAct('gmail.draft.update', { draftId: draft.current, ...message }, { quiet: true })
      : await googleAct('gmail.draft', { ...message, ...(start.replyTo ? { replyTo: start.replyTo } : {}) }, { quiet: true })
    if (ok) draft.current = ok.draftId
    return !!ok
  }
  const leave = async () => {
    if (busy) return
    if (!dirty) return onClose()
    setBusy('save')
    const ok = await save()
    setBusy(null)
    if (!ok) return setProblem({ field: 'all', text: 'The draft wasn’t saved. Try again, or discard it.' })
    useUi.getState().toast({ text: 'Kept as a draft in Gmail' })
    onClose()
  }
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const bad = badAddress(v.to), badCc = badAddress(v.cc)
    if (!v.to.trim()) return setProblem({ field: 'to', text: 'Who is it for?' })
    if (bad) return setProblem({ field: 'to', text: `“${bad}” isn’t an email address.` })
    if (badCc) { setWithCc(true); return setProblem({ field: 'cc', text: `“${badCc}” isn’t an email address.` }) }
    setBusy('send')
    // Saved first, then sent: if sending fails, the message is still in Drafts.
    const ok = await save() && await googleAct('gmail.send', { draftId: draft.current }, { quiet: true })
    setBusy(null)
    if (!ok) return setProblem({ field: 'all', text: draft.current ? 'It wasn’t sent. What you wrote is in your drafts; try again.' : 'It wasn’t sent. Try again.' })
    useUi.getState().toast({ text: `Sent to ${v.to.trim()}` })
    onClose()
  }
  return (
    <Modal open onClose={leave} size="l" title={start.draftId ? 'Draft' : start.replyTo ? 'Reply' : 'New message'} onSubmit={send}
      footer={<><Button variant="ghost" disabled={!!busy} onClick={onClose}>{dirty ? 'Discard' : 'Cancel'}</Button><span className="page-spacer" />
        <Button loading={busy === 'save'} disabled={!dirty || !!busy} onClick={leave}>Keep as draft</Button>
        <Button type="submit" variant="primary" icon={<Send size={14} />} loading={busy === 'send'} disabled={busy === 'save'}>Send</Button></>}>
      <div className="form-grid g-compose" onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); e.currentTarget.closest('form')?.requestSubmit() } }}>
        <Field label="To" error={problem?.field === 'to' ? problem.text : undefined} aside={!withCc && <button type="button" className="link-btn" onClick={() => setWithCc(true)}>Add Cc</button>}>
          <Input value={v.to} inputMode="email" onChange={e => set({ to: e.target.value })} placeholder="ana@example.com" data-autofocus={!start.to || undefined} /></Field>
        {withCc && <Field label="Cc" error={problem?.field === 'cc' ? problem.text : undefined}><Input value={v.cc} inputMode="email" onChange={e => set({ cc: e.target.value })} /></Field>}
        <Field label="Subject"><Input value={v.subject} onChange={e => set({ subject: e.target.value })} /></Field>
        <Field label="Message"><TextArea rows={10} autosize maxRows={22} value={v.text} onChange={e => set({ text: e.target.value })} data-autofocus={start.to ? true : undefined} /></Field>
        {start.quote && <details className="g-quote"><summary>{start.replyTo ? 'Earlier message, sent along' : 'The forwarded message'}{start.replyTo && <button type="button" className="link-btn" onClick={e => { e.preventDefault(); setQuoting(!quoting) }}>{quoting ? 'Leave it out' : 'Put it back'}</button>}</summary>{quoting && <pre>{start.quote.trim()}</pre>}</details>}
        {start.note && <p className="notice amber">{start.note}</p>}
        {problem?.field === 'all' && <p className="notice red" role="alert">{problem.text}</p>}
      </div>
    </Modal>
  )
}
