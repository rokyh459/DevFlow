import React, { useEffect, useId, useRef, useState } from 'react'
import { KeyRound, Plus, Star } from 'lucide-react'
import { nowIso } from '@devflow/core/model/ids'
import { entryOf, type Entry, type Kind } from '@devflow/core/secrets/entry'
import { KIND, OF_PROJECT, PERSONAL, type FieldDef } from '@devflow/core/secrets/kinds'
import { placesOf } from '@devflow/core/secrets/envs'
import { changed, mergeEntries } from '@devflow/core/secrets/merge'
import { Button, Dropdown, Field, Fold, FoldToggle, Input, TagInput, TextArea, WindowForm } from '@devflow/ui'
import { savedCategory } from '../store/categories'
import { saveEntry } from '../store/entries'
import { CategoryField } from './categories'
import { hostOf, saving, usePasswords, type Item } from './data'
import { followDrafts, keepOnLock, type Draft } from './drafts'
import { AddFactor, FactorFields } from './factors'
import { FieldInput } from './FieldInput'
import { KIND_ICON } from './kinds'
import { inPair, mainFields, moreFields, saidMore } from './layout'
import { AddField, OwnFields } from './OwnFields'
import { ofProject } from './project/data'
import { EnvPick } from './project/EnvPick'
import { EnvFields } from './project/Keys'
import { StartFrom } from './project/Service'
import { openPrivate } from './Private'
import { NOT_OURS } from './SecretField'

/** A new one, or a change to one. */
export const openEntry = (item?: Item, start: Partial<Entry> = {}, projectId: string | null = null) => {
  const entry = item?.entry ?? entryOf(start)
  open({ id: item?.id ?? null, projectId: item?.projectId ?? projectId, start: entry, now: entry })
}
const open = (draft: Draft) => openPrivate(close => <EntryForm draft={draft} close={close} />, { icon: <KeyRound size={16} />, ...(draft.id ? { id: `password-edit:${draft.id}` } : {}) })
followDrafts(open)

function EntryForm({ draft: { id, projectId, start, now }, close }: { draft: Draft; close: () => void }) {
  const [v, setV] = useState(now), [busy, setBusy] = useState(false), data = usePasswords(), latest = useRef(v)
  const set = (p: Partial<Entry>) => setV(x => ({ ...x, ...p }))
  latest.current = v
  useEffect(() => keepOnLock(() => (latest.current === start ? null : { id, projectId, start, now: latest.current })), []) // eslint-disable-line react-hooks/exhaustive-deps
  const sites = v.sites.filter(s => s.trim()), title = v.title.trim() || (sites[0] ? hostOf(sites[0]) : '')
  const def = KIND[v.kind], kinds = projectId ? OF_PROJECT : PERSONAL, of = data && projectId ? ofProject(data, projectId) : null, what = projectId ? def.label.replace(/^[A-Z](?=[a-z])/,
    c => c.toLowerCase()) : 'password'
  const rare = moreFields(v.kind), [more, setMore] = useState(false), moreId = useId()
  const setOwn = (own: Entry['own']) => set({ own }), setFactors = (factors: Entry['factors']) => set({ factors })
  const field = (f: FieldDef) => <FieldInput key={`${v.kind}.${f.id}`} def={f} half={inPair(v.kind, f.id)} value={v.fields[f.id] ?? ''}
    known={[v.title, v.fields.user ?? '', ...v.sites]} onChange={x => set({ fields: { ...v.fields, [f.id]: x } })} />
  const tags = <Field label="Tags" className={projectId ? undefined : 'half'}><TagInput value={v.tags} suggestions={[...new Set(data?.own.flatMap(i => i.entry.tags))]}
    onChange={tags => set({ tags })} /></Field>
  // As it is now, with what was chosen here on top.
  const where = of && placesOf([...of.all.filter(i => i.id !== id), { id: id ?? '', entry: v }], of.envs).get(id ?? '')!
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title || busy) return
    setBusy(true)
    const typed: Entry = { ...v, title, sites, own: Object.fromEntries(Object.entries(v.own).filter(([, f]) => f.label.trim() || f.value)) }
    // Only what was changed here goes on top of what is saved now: another device may have changed the rest.
    const saved = await saving(async () => {
      const mine = { ...typed, category: await savedCategory(typed.category, data?.categories ?? []) }
      return saveEntry(id, projectId, saved => (saved ? mergeEntries(saved, changed(start, mine, nowIso())) : mine))
    })
    setBusy(false)
    if (saved) close()
  }
  return (
    <WindowForm title={`${id ? 'Edit' : 'New'} ${what}`} name={title} onSubmit={e => void save(e)} footer={<>
      {!projectId && <Button variant="ghost" className="pw-first" icon={<Star size={14} className={v.favorite ? 'pw-star' : undefined} fill={v.favorite ? 'currentColor'
        : 'none'} />} aria-pressed={v.favorite} onClick={() => set({ favorite: !v.favorite })}>Favourite</Button>}
      <Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!title}>Save</Button></>}>
      <div className="form-grid pw-form">
        <Field label="Name" className="half"><Input {...NOT_OURS} autoFocus={!id} maxLength={200} value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        <Field label="Kind" className="half"><Dropdown label="Kind" value={v.kind} onChange={k => k && set({ kind: k as Kind })}
          options={kinds.map(k => { const Icon = KIND_ICON[k]; return { value: k, label: KIND[k].label, icon: <Icon size={14} /> } })} /></Field>
        {v.kind === 'service' && !id && <StartFrom value={v} onChange={set} />}
        {of && v.kind !== 'service' && of.services.length > 0 && <Field label="Service" className={v.kind === 'login' ? 'half' : undefined}>
          <Dropdown label="Service" allowEmpty="None" value={v.service}
          options={of.services.map(s => ({ value: s.id, label: s.entry.title }))} onChange={service => set({ service })} /></Field>}
        {of && v.kind === 'login' && <Field label="From Passwords" className={of.services.length ? 'half' : undefined}><Dropdown label="From Passwords" allowEmpty="Its own" value={v.login}
          options={data!.own.filter(i => i.entry.kind === 'login').map(i => ({ value: i.id, label: i.entry.title }))} onChange={login => set({ login, title: v.title || (login
            ? data!.byId.get(login)?.entry.title ?? '' : '') })} /></Field>}
        {def.envs && of && <EnvFields value={v.envs} envs={of.envs} onChange={envs => set({ envs })} />}
        {where && of && !def.envs && of.envs.length > 1 && <Field label="Environments">
          <EnvPick value={where} envs={of.envs} onChange={environment => set({ fields: { ...v.fields, environment } })} /></Field>}
        {!v.login && mainFields(v.kind).filter(f => f.type !== 'environment').map(field)}
        {def.sites && !v.login && <Sites value={v.sites} onChange={sites => set({ sites })} />}
        {def.factors && !v.login && <FactorFields value={v.factors} onChange={setFactors} />}
        <OwnFields value={v.own} onChange={setOwn} />
        <div className="pw-add">{def.factors && !v.login && <AddFactor value={v.factors} onChange={setFactors} />}<AddField value={v.own} onChange={setOwn} /></div>
        {!projectId && <CategoryField value={v.category} categories={data?.categories ?? []} onChange={category => set({ category })} />}
        {!rare.length && tags}
        <Field label="Notes"><TextArea {...NOT_OURS} autosize rows={v.kind === 'note' ? 8 : 2} value={v.notes} onChange={e => set({ notes: e.target.value })} /></Field>
        {rare.length > 0 && <div className="pw-more">
          <FoldToggle across open={more} onToggle={() => setMore(!more)} label="More" controls={moreId}><strong>More</strong><span>{saidMore(v)}</span></FoldToggle>
          <Fold open={more} id={moreId}><div className="form-grid pw-form">{rare.map(field)}{tags}</div></Fold>
        </div>}
      </div>
    </WindowForm>
  )
}

/** One, and as many more as there are. */
function Sites({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const list = value.length ? value : ['']
  return <>
    {list.map((s, i) => <Field key={i} label={i ? `Website ${i + 1}` : 'Website'}>
      <Input {...NOT_OURS} inputMode="url" value={s} onChange={e => onChange(list.map((x, n) => (n === i ? e.target.value : x)))} /></Field>)}
    {!!list.at(-1)?.trim() && <div><Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => onChange([...list, ''])}>Another website</Button></div>}
  </>
}
