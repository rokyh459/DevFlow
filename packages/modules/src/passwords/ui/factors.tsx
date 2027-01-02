import { useEffect, useRef, useState } from 'react'
import { Copy, KeySquare, ListChecks, MessageSquare, Plus, QrCode, Smartphone, Timer, X, type LucideIcon } from 'lucide-react'
import { newId } from '@devflow/core/model/ids'
import type { Entry, Factor } from '@devflow/core/secrets/entry'
import { codeAt, readBase32, readOtpLink, secondsLeft } from '@devflow/core/secrets/totp'
import { useNow } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Field, IconButton, Input, Menu } from '@devflow/ui'
import { saveEntry } from '../store/entries'
import { copySecret } from './copy'
import { saving, type Item } from './data'
import { NOT_OURS, SecretArea, SecretInput } from './SecretField'

type Type = Factor['type']
/** The ways to prove it is you. `where`: what is asked about where it is. */
export const FACTOR: Record<Type, { label: string; where: string; icon: LucideIcon }> = {
  totp: { label: 'Authenticator', where: 'Also in', icon: Timer }, codes: { label: 'Backup codes', where: 'Printed copy', icon: ListChecks },
  key: { label: 'Security key or passkey', where: 'Where it is', icon: KeySquare }, message: { label: 'SMS, call or email', where: 'Number or address', icon: MessageSquare },
  app: { label: 'Approval in an app', where: 'App and device', icon: Smartphone },
}
const TYPES = (Object.keys(FACTOR) as Type[]).map(value => { const { label, icon: Icon } = FACTOR[value]; return { value, label, icon: <Icon size={14} /> } })
const inOrder = (all: Entry['factors']) => Object.entries(all).sort((a, b) => a[1].order - b[1].order)
const empty = (type: Type, order: number): Factor => ({ type, label: '', order, secret: '', digits: 6, period: 30, algorithm: 'SHA-1', where: '', spare: false, codes: [] })
const LOW = 2

/** In the form: as many as the account has. */
export function FactorFields({ value, onChange }: { value: Entry['factors']; onChange: (v: Entry['factors']) => void }) {
  const list = inOrder(value), set = (id: string, p: Partial<Factor>) => onChange({ ...value, [id]: { ...value[id], ...p } })
  return <>
    {list.map(([id, f]) => {
      const { label, where, icon: Icon } = FACTOR[f.type]
      return (
        <fieldset key={id} className="pw-factor">
          <legend><Icon size={14} aria-hidden="true" />{label}</legend>
          <span className="pw-remove"><IconButton small label={`Remove ${label}`} onClick={() => onChange(Object.fromEntries(list.filter(([x]) => x !== id)))}><X size={14} /></IconButton></span>
          {f.type === 'totp' && <SetupKey factor={f} onChange={p => set(id, p)} />}
          {f.type === 'codes' && <Codes codes={f.codes} onChange={codes => set(id, { codes })} />}
          <Field label={where}><Input {...NOT_OURS} maxLength={300} value={f.where} onChange={e => set(id, { where: e.target.value })} /></Field>
          {f.type === 'key' && <Checkbox checked={f.spare} onChange={spare => set(id, { spare })} label="There is a spare" />}
        </fieldset>
      )
    })}
  </>
}
export const AddFactor = ({ value, onChange }: { value: Entry['factors']; onChange: (v: Entry['factors']) => void }) => (
  <Menu label="Kind of 2FA" items={TYPES} onPick={type => onChange({ ...value, [newId()]: empty(type, (inOrder(value).at(-1)?.[1].order ?? 0) + 1) })}
    trigger={p => <Button size="s" icon={<Plus size={13} />} {...p}>Add 2FA</Button>} />
)

/** The key a site shows under its QR code, or the link that is in it. */
function SetupKey({ factor: f, onChange }: { factor: Factor; onChange: (p: Partial<Factor>) => void }) {
  const take = (text: string) => {
    const link = readOtpLink(text)
    onChange(link ? { secret: link.secret, digits: link.digits, period: link.period, algorithm: link.algorithm, label: link.issuer } : { secret: text })
  }
  return <>
    <Field label="Setup key" hint="Empty: only where it is. With it, this has both factors." error={f.secret && !readBase32(f.secret) ? 'Letters and the numbers 2 to 7' : undefined}>
      <SecretInput value={f.secret} onChange={e => take(e.target.value)} trailing={<ScanQr onText={take} />} /></Field>
    {f.secret && readBase32(f.secret) && <Code factor={f} />}
  </>
}
/** The QR code of a site, as a picture of it: a screenshot that was saved. */
function ScanQr({ onText }: { onText: (text: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const read = async (file?: File) => {
    if (!file) return
    const text = await (await import('./qr')).readQr(file)
    if (text && readOtpLink(text)) onText(text)
    else useUi.getState().toast({ text: 'There is no QR code for 2FA in this picture.', tone: 'error' })
  }
  return <><button type="button" className="control-btn" aria-label="Read a QR picture" onClick={() => input.current?.click()}><QrCode size={15} /></button>
    <input ref={input} type="file" accept="image/*" hidden tabIndex={-1} onChange={e => { void read(e.target.files?.[0]); e.target.value = '' }} /></>
}
function Codes({ codes, onChange }: { codes: Factor['codes']; onChange: (c: Factor['codes']) => void }) {
  const [text, setText] = useState(() => codes.map(c => c.code).join('\n'))
  const take = (typed: string) => {
    setText(typed)
    const used = new Set(codes.filter(c => c.used).map(c => c.code))
    onChange([...new Set(typed.split(/[\n,;]+/).map(c => c.trim()).filter(Boolean))].slice(0, 100).map(code => ({ code: code.slice(0, 100), used: used.has(code) })))
  }
  return <Field label="Codes, one on a line"><SecretArea value={text} onChange={e => take(e.target.value)} /></Field>
}

/** The code of now, and how long it lasts. */
export function Code({ factor: f }: { factor: Factor }) {
  const now = useNow(1000), step = Math.floor(now / 1000 / f.period), left = secondsLeft(f.period, now), [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void codeAt(f, now).then(c => { if (live) setCode(c) })
    return () => { live = false }
  }, [step, f.secret, f.digits, f.period, f.algorithm]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!code) return null
  const half = Math.ceil(code.length / 2)
  return (
    <span className="pw-code" data-late={left <= 5 || undefined}>
      <output data-secret aria-label="Code">{code.slice(0, half)} {code.slice(half)}</output>
      <svg viewBox="0 0 20 20" role="img" aria-label={`${left} seconds left`}><circle cx="10" cy="10" r="8" pathLength="1" />
        <circle cx="10" cy="10" r="8" pathLength="1" strokeDasharray={`${left / f.period} 1`} /></svg>
      <IconButton small label="Copy the code" onClick={() => void codeAt(f).then(c => (c ? copySecret('Code', c) : null))}><Copy size={14} /></IconButton>
    </span>
  )
}

/** In the details: the codes to use, and where the rest is. */
export function Factors({ item }: { item: Item }) {
  const list = inOrder(item.entry.factors)
  if (!list.length) return null
  return (
    <section><h3 className="label">2FA</h3>
      <ul className="pw-factors">{list.map(([id, f]) => {
        const { label, icon: Icon } = FACTOR[f.type], left = f.codes.filter(c => !c.used).length
        const use = (code: string, used: boolean) => void saving(() => saveEntry((item.from ?? item).id, (item.from ?? item).projectId, e => {
          const now = e!.factors[id]
          return now ? { ...e!, factors: { ...e!.factors, [id]: { ...now, codes: now.codes.map(c => (c.code === code ? { ...c, used } : c)) } } } : e!
        }))
        return (
          <li key={id}>
            <Icon size={15} aria-hidden="true" />
            <div><strong>{label}</strong>{f.where && <span className="faint">{f.where}</span>}{f.type === 'key' && !f.spare && <span className="pw-warn">No spare</span>}
              {f.type === 'codes' && <span className={left <= LOW ? 'pw-warn' : 'faint'}>{left} of {f.codes.length} left</span>}</div>
            {f.type === 'totp' && f.secret && <Code factor={f} />}
            {f.codes.length > 0 && <Used codes={f.codes} onUse={use} />}
          </li>
        )
      })}</ul>
    </section>
  )
}

/** A click copies one; the box says it was used. */
function Used({ codes, onUse }: { codes: Factor['codes']; onUse: (code: string, used: boolean) => void }) {
  const [shown, setShown] = useState(false)
  if (!shown) return <Button size="s" variant="ghost" onClick={() => setShown(true)}>Show the codes</Button>
  return <div className="pw-codes" data-secret>{codes.map(c => (
    <div key={c.code} data-used={c.used || undefined}><Checkbox checked={c.used} onChange={used => onUse(c.code, used)} label={c.code} />
      <IconButton small label={`Copy ${c.code}`} disabled={c.used} onClick={() => void copySecret('Code', c.code)}><Copy size={13} /></IconButton></div>
  ))}</div>
}
