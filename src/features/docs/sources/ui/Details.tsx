import { FolderSync, Unplug } from 'lucide-react'
import { sources } from '../../../../core/local/sources'
import type { Doc, Folder } from '../../../../core/model/schemas'
import { ago, plural } from '../../../../app/format'
import { useBusy } from '../../../../app/hooks'
import { useUi } from '../../../../app/state'
import { Button, EmptyState, WindowForm } from '../../../../ui'
import { isFolder } from '../check'
import { openListen, openReview, stopListening } from './open'
import { lookNow, useSources } from './store'
import './sources.css'

/** Where a doc or folder listens on this computer, how that goes, and the way to stop. */
export function Details({ record, link, file, close }: { record: Doc | Folder; link: string; file: string; close: () => void }) {
  const looked = useSources(record.projectId), at = looked?.get(link), [busy, run] = useBusy()
  const name = isFolder(record) ? record.name : record.title
  if (!at) return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<Button variant="primary" onClick={() => { close(); openListen(record) }}>Choose where it is</Button>}>
      <EmptyState compact art="link" title="Not listening on this computer">Choose the file or folder here. Your other computers have their own.</EmptyState>
    </WindowForm>
  )
  const { off, path, kind } = at.link, changes = at.found?.changes.filter(c => !file || c.path === file) ?? [], left = !!file && off.includes(file)
  const ask = changes.length > 0 && !left, say = (text: string) => useUi.getState().toast({ text })
  const skip = (f: string, on: boolean) => run(async () => { await sources.skip(link, f, on); await lookNow(); say(on ? `“${name}” stopped listening` : 'Listening again') })
  const stop = () => run(async () => { await stopListening(link); say(`“${name}” stopped listening. Nothing was deleted.`); close() })
  const state = at.error ?? (left ? 'Stopped for this file' : changes.length ? `${plural(changes.length, 'change')} to decide about` : 'In step')
  return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<>
      {file ? <Button icon={left ? <FolderSync size={14} /> : <Unplug size={14} />} loading={busy} onClick={() => skip(file, !left)}>{left ? 'Listen again' : 'Stop listening'}</Button>
        : <Button icon={<Unplug size={14} />} loading={busy} onClick={stop}>Stop listening</Button>}
      <Button variant="primary" onClick={() => { close(); if (ask) openReview(link, file || undefined) }}>{ask ? 'Review' : 'Done'}</Button>
    </>}>
      <dl className="source-facts">
        <div><dt>{kind === 'folder' ? 'Folder' : 'File'}</dt><dd className="mono">{file ? `${path}/${file}` : path}</dd></div>
        <div><dt>State</dt><dd data-tone={at.error ? 'amber' : undefined}>{state}</dd></div>
        <div><dt>Checked</dt><dd>{ago(at.at)}</dd></div>
        {!!at.found?.big.length && !file && <div><dt>Over 5 MB</dt><dd>{at.found.big.join(', ')}</dd></div>}
      </dl>
      {!file && <Button size="s" className="source-other" onClick={() => { close(); openListen(record, path) }}>Choose another {kind}…</Button>}
      {!file && off.length > 0 && <section className="source-off"><h3>Not listening to</h3>
        <ul>{off.map(f => <li key={f}><span className="mono">{f}</span><Button size="s" variant="ghost" disabled={busy} onClick={() => skip(f, false)}>Listen again</Button></li>)}</ul></section>}
      <p className="set-hint">Only this computer. Your other computers listen by themselves.</p>
    </WindowForm>
  )
}
