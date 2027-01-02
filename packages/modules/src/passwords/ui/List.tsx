import React, { useEffect, useMemo, useState } from 'react'
import { ArrowUpDown, Copy, KeyRound, LockKeyhole, Plus, Star, Timer, Upload, User } from 'lucide-react'
import type { Kind } from '@devflow/core/secrets/entry'
import { KIND } from '@devflow/core/secrets/kinds'
import { codeAt } from '@devflow/core/secrets/totp'
import { Page } from '@devflow/kit/layout/Page'
import { Button, Card, Dropdown, EmptyState, Ghost, IconButton, Paged, SearchField } from '@devflow/ui'
import { lock } from '../store/lock'
import { Closed, LateOnes } from './Closed'
import { copySecret } from './copy'
import { getUsed, hostOf, markUsed, usePasswords, type Item, type PasswordData } from './data'
import { openDetail } from './Detail'
import { openEntry } from './EntryForm'
import { openImport } from './Import'
import { KIND_ICON, Mark, secretOf, underName, userOf } from './kinds'
import { Views } from './Views'

const SORTS = [{ value: 'name', label: 'Name' }, { value: 'used', label: 'Last used' }, { value: 'changed', label: 'Last changed' }] as const
type Sort = (typeof SORTS)[number]['value']
const FAVORITES = 'favorites', NO_CATEGORY = 'none'

/** The words that find it. Never a password, or typing one would show whose it is. */
export const wordsOf = ({ entry: e }: Item, category?: Item) =>
  [e.title, KIND[e.kind].label, category?.entry.title, ...e.tags, ...e.sites, e.notes,
    ...KIND[e.kind].fields.filter(f => f.type === 'text' || f.type === 'user').map(f => e.fields[f.id])].filter(Boolean).join(' ').toLowerCase()

export function List() {
  const data = usePasswords()
  return (
    <Page title="Passwords" icon={KeyRound} count={data?.own.length} views={data?.own.length ? <Views now="all" /> : undefined} actions={<>
      <Button size="s" icon={<LockKeyhole size={14} />} onClick={() => void lock()}>Lock</Button>
      <Button size="s" variant="primary" icon={<Plus size={14} />} onClick={() => openEntry()}>Add</Button>
    </>}>
      <Ghost on={!data}>{data && <><Closed closed={data.closed} /><LateOnes late={data.late} />
        {data.own.length ? <Found data={data} /> : <EmptyState art="locked" title="No passwords yet"
          actions={<><Button variant="primary" icon={<Plus size={14} />} onClick={() => openEntry()}>Add a password</Button>
            <Button icon={<Upload size={14} />} onClick={openImport}>Import</Button></>} />}</>}</Ghost>
    </Page>
  )
}

function Found({ data }: { data: PasswordData }) {
  const [text, setText] = useState(''), [where, setWhere] = useState<string | null>(null), [kind, setKind] = useState<Kind | null>(null), [sort, setSort] = useState<Sort>('name')
  const [used, setUsed] = useState<Record<string, number>>({})
  useEffect(() => { void getUsed().then(setUsed) }, [sort])
  const list = useMemo(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const found = data.own.filter(i => {
      const { category, favorite, kind: own } = i.entry, group = category ? data.byId.get(category) : undefined
      if (kind && own !== kind) return false
      if (where && !(where === FAVORITES ? favorite : where === NO_CATEGORY ? !group : category === where)) return false
      if (!words.length) return true
      const all = wordsOf(i, group)
      return words.every(w => all.includes(w))
    })
    if (sort === 'used') found.sort((a, b) => (used[b.id] ?? 0) - (used[a.id] ?? 0))
    if (sort === 'changed') found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return found
  }, [data, text, where, kind, sort, used])
  const kinds = [...new Set(data.own.map(i => i.entry.kind))]
  const places = [
    { value: FAVORITES, label: 'Favourites', icon: <Star size={14} /> },
    ...data.categories.map(c => ({ value: c.id, label: c.entry.title, icon: <span>{c.entry.icon}</span> })),
    { value: NO_CATEGORY, label: 'No category' },
  ]
  return <>
    <div className="toolbar">
      <SearchField size="s" wrapperClassName="toolbar-search" value={text} onChange={setText} placeholder="Find…" aria-label="Find a password" autoFocus />
      <Dropdown size="s" variant="ghost" className="dt-filter" label="Category" prefix="Category" allowEmpty="Any" value={where} options={places} onChange={setWhere} />
      {(kinds.length > 1 || kind) && <Dropdown size="s" variant="ghost" className="dt-filter" label="Kind" prefix="Kind" allowEmpty="Any" value={kind}
        options={kinds.map(k => { const Icon = KIND_ICON[k]; return { value: k, label: KIND[k].label, icon: <Icon size={14} /> } })} onChange={setKind} />}
      <Dropdown size="s" variant="ghost" className="pw-sort" label="Sort" icon={<ArrowUpDown size={13} />} value={sort} options={SORTS} onChange={s => s && setSort(s)} />
    </div>
    {list.length ? <Card><Paged items={list} size={50} noun={['password', 'passwords']}>{page =>
      <div className="rows">{page.map(i => <Row key={i.id} item={i} category={i.entry.category ? data.byId.get(i.entry.category) : undefined} />)}</div>}</Paged></Card>
      : <EmptyState art="search" compact title={text.trim() ? `Nothing found for “${text.trim()}”` : 'Nothing found'}
          actions={<Button size="s" onClick={() => { setText(''); setWhere(null); setKind(null) }}>Show all</Button>} />}
  </>
}

/** A click opens it. Ctrl or ⌘ with C copies its password, with B its user name. */
export function Row({ item, category, meta, note, end }: {
  item: Item; category?: Item; meta?: React.ReactNode; /** In place of what is under its name. */ note?: React.ReactNode; /** At the end, also with a note. */ end?: React.ReactNode
}) {
  const { entry: e, id } = item, user = userOf(e), secret = secretOf(e), under = underName(e)
  const otp = Object.values(e.factors).find(f => f.type === 'totp' && f.secret)
  const copy = (what: { label: string; value: string } | null) => { if (what) { void copySecret(what.label, what.value); void markUsed(id) } }
  const onKey = (k: React.KeyboardEvent) => {
    if (!(k.metaKey || k.ctrlKey) || k.shiftKey || k.altKey) return
    const what = k.key.toLowerCase() === 'c' ? secret : k.key.toLowerCase() === 'b' ? user : null
    if (what) { k.preventDefault(); k.stopPropagation(); copy(what) }
  }
  return (
    <div className="row pw-row" data-testid="password-row" onKeyDown={onKey}>
      <button type="button" className="row-open" aria-label={e.title} onClick={() => { openDetail(id); void markUsed(id) }} />
      <Mark entry={e} category={category} />
      <span className="pw-names"><span className="row-title">{e.title}</span>{(note ?? under) && <span className="row-title faint">{note ?? under}</span>}</span>
      {e.favorite && <Star size={13} className="pw-star" fill="currentColor" aria-label="Favourite" />}
      {!note && (meta ?? (e.sites[0] && under !== hostOf(e.sites[0]) && <span className="row-meta pw-site">{hostOf(e.sites[0])}</span>))}
      {end}
      <span className="row-actions">
        {user && <IconButton small label={`Copy the ${user.label.toLowerCase()} of ${e.title}`} onClick={() => copy(user)}><User size={14} /></IconButton>}
        {otp && <IconButton small label={`Copy the 2FA code of ${e.title}`} onClick={() => void codeAt(otp).then(code => copy(code ? { label: 'Code', value: code } : null))}>
          <Timer size={14} /></IconButton>}
        {secret && <IconButton small label={`Copy the ${secret.label.toLowerCase()} of ${e.title}`} onClick={() => copy(secret)}><Copy size={14} /></IconButton>}
      </span>
    </div>
  )
}
