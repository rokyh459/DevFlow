import React, { useState } from 'react'
import { Copy, ExternalLink, Eye, EyeOff, History, KeyRound, Pencil, Star, Trash2 } from 'lucide-react'
import type { Entry } from '@devflow/core/secrets/entry'
import { ENVS, type Env } from '@devflow/core/model/environments'
import { isHidden, KIND, type FieldDef } from '@devflow/core/secrets/kinds'
import { act } from '@devflow/kit/data/hooks'
import { ago, day } from '@devflow/kit/data/format'
import { Button, ButtonLink, Fold, IconButton, Pill, WindowPanel } from '@devflow/ui'
import { saveEntry } from '../store/entries'
import { copySecret } from './copy'
import { hostOf, linkOf, markUsed, saving, usePasswords, type Item } from './data'
import { openEntry } from './EntryForm'
import { Factors } from './factors'
import { linked, ofProject, type Credentials } from './project/data'
import { EnvPick } from './project/EnvPick'
import { EnvValues } from './project/Keys'
import { openReplace } from './project/Replace'
import { OfService, priceOf } from './project/Service'
import { openPrivate } from './Private'

export const openDetail = (id: string) => openPrivate(close => <Detail id={id} close={close} />, { id: `password:${id}`, icon: <KeyRound size={16} /> })

const DOTS = '••••••••••••'
/** One value: read, shown and copied. */
export function Value({ label, says = label, value, hidden, warn, link, mono, quiet, onCopy, children }: {
  label: string; /** What it is called when copied. */ says?: string; value: string; /** Seldom copied: its button comes when pointed at. */ quiet?: boolean; hidden?: boolean; /** Of the live environment. */ warn?: boolean; link?: boolean; mono?: boolean; onCopy?: () => void; children?: React.ReactNode
}) {
  const [shown, setShown] = useState(false), href = link ? linkOf(value) : null
  return (
    <div className="pw-value" data-production={warn || undefined}>
      <dt>{label}</dt>
      <dd className={hidden || mono ? 'pw-mono' : undefined} data-secret={hidden || undefined}>
        {href ? <a href={href} target="_blank" rel="noopener noreferrer">{value}<ExternalLink size={12} aria-hidden="true" /></a> : hidden && !shown ? DOTS : value}</dd>
      <span className="pw-tools" data-quiet={quiet || undefined}>
        {children}
        {hidden && <IconButton small label={`${shown ? 'Hide' : 'Show'} the ${says.toLowerCase()}`} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={14} />
          : <Eye size={14} />}</IconButton>}
        <IconButton small label={`Copy the ${says.toLowerCase()}`} onClick={() => { void copySecret(says, value); onCopy?.() }}><Copy size={14} /></IconButton>
      </span>
    </div>
  )
}

function Detail({ id, close }: { id: string; close: () => void }) {
  const data = usePasswords(), item = data?.byId.get(id)
  if (!data) return null
  if (!item) return <WindowPanel label="Password"><p className="faint">It was deleted.</p></WindowPanel>
  const star = () => void saving(() => saveEntry(id, item.projectId, e => ({ ...e!, favorite: !item.entry.favorite })))
  const trash = async () => { if (await act('secret.delete', { id })) close() }
  return (
    <WindowPanel label={item.entry.title} width={480} footer={<>
      <Button variant="ghost" className="pw-first" icon={<Trash2 size={14} />} onClick={() => void trash()}>Move to Trash</Button>
      {!item.projectId && <IconButton label={item.entry.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={item.entry.favorite} onClick={star}>
        <Star size={15} className={item.entry.favorite ? 'pw-star' : undefined} fill={item.entry.favorite ? 'currentColor' : 'none'} /></IconButton>}
      <Button variant="primary" icon={<Pencil size={14} />} onClick={() => { close(); openEntry(item) }}>Edit</Button>
    </>}>
      <Values item={linked(data, item)} all={item.projectId ? ofProject(data, item.projectId) : undefined}
        category={item.entry.category ? data.byId.get(item.entry.category) : undefined} onSet={env => { close(); openReplace(id, env) }} />
    </WindowPanel>
  )
}

function Values({ item, category, all, onSet }: { item: Item; category?: Item; /** What its project has. */ all?: Credentials; onSet: (env: string) => void }) {
  const e = item.entry, def = KIND[e.kind], envs = all?.envs ?? [], isService = e.kind === 'service', used = () => void markUsed(item.id)
  const own = Object.entries(e.own).sort((a, b) => a[1].order - b[1].order), service = e.service ? all?.byId.get(e.service) : undefined
  // A service's pages are buttons, its purpose a line of text and its price one value.
  const pages = isService ? [...def.fields.filter(f => f.type === 'link').map(f => ({ label: f.label, value: e.fields[f.id] ?? '' })), ...e.sites.map(s => ({ label: hostOf(s), value: s }))]
    .flatMap(p => { const href = linkOf(p.value); return p.value && href ? [{ ...p, href }] : [] }) : []
  const apart = (f: FieldDef) => f.type === 'environment' || (isService && (f.type === 'link' || ['about', 'currency', 'cycle'].includes(f.id)))
  const shown = (f: FieldDef) => { const v = e.fields[f.id] ?? ''; return f.id === 'price' ? priceOf(e) || (e.fields.cycle ?? '') : f.type === 'date' && v ? day(v) : v }
  const quiet = (f: FieldDef) => (isService || e.kind === 'key') && f.type !== 'user'
  const facts = [
    service && <div key="service" className="pw-value"><dt>Service</dt><dd><button type="button" className="link-btn" onClick={() => openDetail(service.id)}>{service.entry.title}</button></dd></div>,
    ...def.fields.map(f => !apart(f) && shown(f) && <Value key={f.id} label={f.label} value={shown(f)} hidden={isHidden(f.type)} link={f.type === 'link'}
      quiet={quiet(f)} onCopy={used} />),
    ...(isService ? [] : e.sites.map((s, i) => <Value key={`site.${i}`} label={i ? `Website ${i + 1}` : 'Website'} value={s} link />)),
    ...own.map(([id, f]) => f.value && <Value key={id} label={f.label} value={f.type === 'date' ? day(f.value) : f.value} hidden={f.type === 'hidden'} link={f.type === 'link'} onCopy={used} />),
  ].filter(Boolean)
  const choose = (environment: string) => void saving(() => saveEntry(item.id, item.projectId, now => ({ ...now!, fields: { ...now!.fields, environment } })))
  return (
    <div className="pw-detail">
      <div className="pw-top"><div className="pw-tags"><Pill>{def.label}</Pill>{category && <Pill>{category.entry.icon} {category.entry.title}</Pill>}
        {e.tags.map(t => <Pill key={t} outline>{t}</Pill>)}</div>
        <span className="faint">Changed {ago(item.updatedAt)}</span></div>
      {isService && e.fields.about && <p>{e.fields.about}</p>}
      {pages.length > 0 && <div className="pw-add">{pages.map(p => <ButtonLink key={p.label} size="s" href={p.href} target="_blank" rel="noopener noreferrer"
        iconRight={<ExternalLink size={12} aria-hidden="true" />}>{p.label}</ButtonLink>)}</div>}
      {all && (def.envs ? <section><h3 className="label">Values</h3><dl className="pw-values"><EnvValues entry={e} envs={envs} onSet={onSet} /></dl></section>
        : envs.length > 1 && <section><h3 className="label">Environments</h3><EnvPick value={all.where.get(item.id) ?? envs} envs={envs} onChange={choose} /></section>)}
      {facts.length > 0 && <dl className="pw-values">{facts}</dl>}
      <Factors item={item} />
      {isService && all && <OfService id={item.id} all={all} />}
      {e.notes && <section><h3 className="label">Notes</h3><p className="pw-notes">{e.notes}</p></section>}
      {e.past.length > 0 && <Past entry={e} envs={envs} />}
    </div>
  )
}

/** What a part of an entry is called: `fields.password`, `own.<id>`. */
export function nameOfPart(e: Entry, path: string, envs: readonly Env[] = ENVS): string {
  const dot = path.indexOf('.'), group = path.slice(0, dot), key = path.slice(dot + 1)
  if (group === 'fields') return KIND[e.kind].fields.find(f => f.id === key)?.label ?? 'Password'
  if (group === 'own') return e.own[key]?.label ?? 'Removed field'
  if (group === 'factors') return e.factors[key]?.label || '2FA'
  if (group === 'envs') return envs.find(x => x.id === key)?.name ?? 'Value'
  return key
}

function Past({ entry: e, envs }: { entry: Entry; envs: readonly Env[] }) {
  const [open, setOpen] = useState(false), id = React.useId()
  return (
    <section>
      <Button size="s" variant="ghost" icon={<History size={13} />} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>Earlier values ({e.past.length})</Button>
      <Fold open={open} id={id}><dl className="pw-values">{e.past.map((p,
        i) => <Value key={i} label={`${nameOfPart(e, p.field, envs.length ? envs : ENVS)}, until ${day(p.at.slice(0, 10))}`} value={p.value} hidden />)}</dl></Fold>
    </section>
  )
}
