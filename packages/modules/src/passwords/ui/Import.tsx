import React, { useState } from 'react'
import { Upload } from 'lucide-react'
import type { Entry } from '@devflow/core/secrets/entry'
import { isSealedFile, openFile, type Named } from '@devflow/core/secrets/file'
import { readImport } from '@devflow/core/secrets/import'
import { plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Field, FileField, WindowForm } from '@devflow/ui'
import { addEntries } from '../store/entries'
import { saving, usePasswords, type Item } from './data'
import { userOf } from './kinds'
import { said } from './Locked'
import { openPrivate } from './Private'
import { SecretArea, SecretInput } from './SecretField'

export const openImport = () => openPrivate(close => <Import close={close} />, { id: 'passwords-import', icon: <Upload size={16} /> })

const sameAs = (e: Entry) => JSON.stringify([e.kind, e.title.toLowerCase(), e.sites[0] ?? '', Object.entries(e.fields).filter(([, v]) => v).sort()])
interface Found { list: Named[]; skipped: number }

function Import({ close }: { close: () => void }) {
  const data = usePasswords(), [files, setFiles] = useState<File[]>([]), [text, setText] = useState(''), [password, setPassword] = useState(''), [sealed, setSealed] = useState('')
  const [found, setFound] = useState<Found | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const read = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const given = sealed || (files[0]?.type.startsWith('image/') ? await import('./qr').then(m => m.readQr(files[0])) : files[0] ? await files[0].text() : text)
      if (given === null) throw new Error('No QR code was found in this picture.')
      if (isSealedFile(given)) {
        if (sealed) setFound({ list: await openFile(given, password), skipped: 0 })
        else setSealed(given)
      } else { const { entries, skipped } = readImport(given); setFound({ list: entries.map((entry, n) => ({ id: String(n), entry })), skipped }) }
    } catch (e) { setError(said(e)) } finally { setBusy(false) }
  }
  if (found && data) return <Choose found={found} own={data.own} categories={data.categories} fromFile={!!files.length} close={close} />
  return (
    <WindowForm title="Import passwords" onSubmit={e => void read(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={sealed ? !password : !files.length && !text.trim()}>Next</Button></>}>
      {sealed ? <Field label="The file’s password" error={error || undefined}><SecretInput autoFocus value={password} onChange={e => setPassword(e.target.value)} /></Field> : <>
        <Field label="File" error={error || undefined} hint="CSV of a browser or 1Password, Bitwarden JSON, a QR picture, or an export from here">
          <FileField files={files} onChange={f => { setFiles(f); setError('') }} accept=".csv,.json,.txt,image/*" /></Field>
        {!files.length && <Field label="Or paste it"><SecretArea value={text} onChange={e => { setText(e.target.value); setError('') }} /></Field>}
      </>}
    </WindowForm>
  )
}

function Choose({ found: { list, skipped }, own, categories, fromFile, close }: { found: Found; own: Item[]; categories: Item[]; fromFile: boolean; close: () => void }) {
  const [entries] = useState(() => { const had = new Set(own.map(i => sameAs(i.entry))); return list.filter(n => n.entry.type === 'entry').map(n => ({ ...n, had: had.has(sameAs(n.entry)) })) })
  const [off, setOff] = useState(() => new Set(entries.filter(e => e.had).map(e => e.id))), [busy, setBusy] = useState(false), on = entries.filter(e => !off.has(e.id))
  const save = async () => {
    setBusy(true)
    const ok = await saving(async () => {
      const used = new Set(on.map(e => e.entry.category)), groups = list.filter(n => n.entry.type === 'category' && used.has(n.id)), at = new Map<string, string>()
      const missing = groups.filter(g => { const there = categories.find(c => c.entry.title.toLowerCase() === g.entry.title.toLowerCase()); if (there) at.set(g.id, there.id); return !there })
      const made = await addEntries(missing.map(g => ({ projectId: null, entry: g.entry })))
      missing.forEach((g, i) => at.set(g.id, made[i]))
      await addEntries(on.map(({ entry }) => ({ projectId: null, entry: { ...entry, category: at.get(entry.category ?? '') ?? null } })))
      return true
    })
    if (!ok) return setBusy(false)
    close()
    useUi.getState().toast({ text: `Imported ${plural(on.length, 'password')}.${fromFile ? ' Delete the file: anyone can read it.' : ''}` })
  }
  return (
    <WindowForm title={`Import ${plural(entries.length, 'password')}`} description={skipped ? `${skipped} couldn’t be read or had no name, and ${skipped === 1 ? 'is' : 'are'} left out.` : undefined}
      onSubmit={e => { e.preventDefault(); void save() }} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!on.length}>Import {on.length}</Button></>}>
      <ul className="pw-import">{entries.map(({ id, entry, had }) => (
        <li key={id}><Checkbox checked={!off.has(id)} onChange={take => setOff(was => { const next = new Set(was); if (take) next.delete(id); else next.add(id); return next })} label={entry.title} />
          <span className="faint">{had ? 'Already here' : userOf(entry)?.value}</span></li>
      ))}</ul>
    </WindowForm>
  )
}
