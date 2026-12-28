import { FolderSync, RefreshCw, Unplug } from 'lucide-react'
import { everyOf, LISTEN_EVERY, sources } from '../../../../core/local/sources'
import type { Doc, Folder } from '../../../../core/model/schemas'
import { ago, plural } from '../../../../app/format'
import { useBusy } from '../../../../app/hooks'
import { useUi } from '../../../../app/state'
import { Button, EmptyState, Select, WindowForm } from '../../../../ui'
import { isFolder } from '../check'
import { openListen, openReview, stopListening } from './open'
import { lookNow, useLooked, useSources } from './store'
import { everyWords } from './words'
import './sources.css'

/** Where a doc or folder listens on this computer, how that goes, and the way to stop. */
export function Details({ record, link, file, close }: { record: Doc | Folder; link: string; file: string; close: () => void }) {
  const looked = useSources(record.projectId), at = looked?.get(link), time = useLooked(s => s.times.get(link)), [busy, run] = useBusy()
  const name = isFolder(record) ? record.name : record.title
  if (!at) return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<Button variant="primary" onClick={() => { close(); openListen(record) }}>Choose where it is</Button>}>
      <EmptyState compact art="link" title="Not listening on this computer">Choose the file or folder here. Your other computers have their own.</EmptyState>
    </WindowForm>
  )
  const { off, path, kind } = at.link, changes = at.found?.changes.filter(c => !file || c.path === file) ?? [], left = !!file && off.includes(file)
  const ask = changes.length > 0 && !left, say = (text: string) => useUi.getState().toast({ text })
  const skip = (f: string, on: boolean) => run(async () => { await sources.skip(link, f, on); await lookNow(link); say(on ? `“${name}” stopped listening` : 'Listening again') })
  const stop = () => run(async () => { await stopListening(link); say(`“${name}” stopped listening. Nothing was deleted.`); close() })
  const setEvery = (v: string | null) => v !== null && run(async () => { await sources.every(link, Number(v)); await lookNow() })
  const state = at.error ?? (time === undefined ? 'Not checked yet' : left ? 'Stopped for this file' : changes.length ? `${plural(changes.length, 'change')} to decide about` : 'In step')
  return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<>
      {file ? <Button icon={left ? <FolderSync size={14} /> : <Unplug size={14} />} loading={busy} onClick={() => skip(file, !left)}>{left ? 'Listen again' : 'Stop listening'}</Button>
        : <Button icon={<Unplug size={14} />} loading={busy} onClick={stop}>Stop listening</Button>}
      <Button variant="primary" onClick={() => { close(); if (ask) openReview(link, file || undefined) }}>{ask ? 'Review' : 'Done'}</Button>
    </>}>
      <dl className="source-facts">
        <div><dt>{kind === 'folder' ? 'Folder' : 'File'}</dt><dd className="mono">{file ? `${path}/${file}` : path}</dd></div>
        <div><dt>State</dt><dd data-tone={at.error ? 'amber' : undefined}>{state}</dd></div>
        <div><dt>Checked</dt><dd className="source-checked">{time === undefined ? 'Not yet' : ago(new Date(time).toISOString())}
          <Button size="s" variant="ghost" icon={<RefreshCw size={13} />} disabled={busy} onClick={() => run(() => lookNow(link))}>Check now</Button></dd></div>
        <div><dt>How often</dt><dd>{file ? `${everyWords(everyOf(at.link))}. Set on the folder.` : <Select size="s" searchable={false} label="How often to check" value={String(everyOf(at.link))} disabled={busy}
          options={LISTEN_EVERY.map(s => ({ value: String(s), label: everyWords(s) }))} onChange={setEvery} />}</dd></div>
        {!!at.found?.big.length && !file && <div><dt>Over 5 MB</dt><dd>{at.found.big.join(', ')}</dd></div>}
      </dl>
      {!file && <Button size="s" className="source-other" onClick={() => { close(); openListen(record, path) }}>Choose another {kind}…</Button>}
      {!file && off.length > 0 && <section className="source-off"><h3>Not listening to</h3>
        <ul>{off.map(f => <li key={f}><span className="mono">{f}</span><Button size="s" variant="ghost" disabled={busy} onClick={() => skip(f, false)}>Listen again</Button></li>)}</ul></section>}
      <p className="set-hint">{everyOf(at.link) > 0 && everyOf(at.link) < 60 && 'While its docs aren’t open, it is checked once a minute. '}Only this computer. Your other computers listen by themselves.</p>
    </WindowForm>
  )
}
