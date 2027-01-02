import { CircleAlert, CircleCheck, CircleDashed, CircleDot, FileText, Folder as FolderIcon, FolderSync, RefreshCw, Unplug } from 'lucide-react'
import { folderName } from '@devflow/core/local/client'
import { LISTEN_EVERY, sources } from '@devflow/core/local/sources'
import type { Doc, Folder } from '@devflow/core/model/schemas'
import { ago, plural } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import { Button, EmptyState, WindowForm } from '@devflow/ui'
import { SetGroup, SetRow } from '@devflow/ui/SettingRows'
import { isFolder } from '../../sources/check'
import { FolderChoices, OwnChoices } from './Choices'
import { openListen, openReview, stopListening } from './open'
import { lookNow, useLooked, useSources } from './store'
import './sources.css'

const ICONS = { green: CircleCheck, blue: CircleDot, amber: CircleAlert, grey: CircleDashed }

/** Where a doc or folder listens on this computer, how that goes, and the way to stop. */
export function Details({ record, link, file, close }: { record: Doc | Folder; link: string; file: string; close: () => void }) {
  const looked = useSources(record.projectId), at = looked?.get(link), time = useLooked(s => s.times.get(link)), [busy, run] = useBusy()
  const name = isFolder(record) ? record.name : record.title
  if (!at) return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<Button variant="primary" onClick={() => { close(); openListen(record) }}>Choose where it is</Button>}>
      <EmptyState compact art="link" title="Not listening on this computer">Each computer has its own file or folder.</EmptyState>
    </WindowForm>
  )
  const { off, path, kind } = at.link, changes = at.found?.changes.filter(c => !file || c.path === file) ?? [], left = !!file && off.includes(file)
  const ask = changes.length > 0 && !left, say = (text: string) => useUi.getState().toast({ text })
  const skip = (f: string, on: boolean) => run(async () => { await sources.skip(link, f, on); await lookNow(link); say(on ? `“${name}” stopped listening` : 'Listening again') })
  const stop = () => run(async () => { await stopListening(link); say(`“${name}” stopped listening. Nothing was deleted.`); close() })
  const [tone, state] = at.error ? ['amber', at.error] as const : time === undefined ? ['grey', 'Not checked yet'] as const : left ? ['grey', 'Stopped for this file'] as const
    : changes.length ? ['blue', `${plural(changes.length, 'change')} to decide about`] as const : ['green', 'In step'] as const
  const Icon = ICONS[tone], whole = file ? `${path}/${file}` : path, own = folderName(whole), where = whole.slice(0, -own.length).replace(/(.)[\\/]$/, '$1')
  return (
    <WindowForm title={`Source of “${name}”`} onClose={close} footer={<>
      {file ? <Button icon={left ? <FolderSync size={14} /> : <Unplug size={14} />} loading={busy} onClick={() => skip(file, !left)}>{left ? 'Listen again' : 'Stop listening'}</Button>
        : <Button icon={<Unplug size={14} />} loading={busy} onClick={stop}>Stop listening</Button>}
      <Button variant="primary" onClick={() => { close(); if (ask) openReview(link, file || undefined) }}>{ask ? 'Review' : 'Done'}</Button>
    </>}>
      <div className="source-now" data-tone={tone} role="status">
        <Icon size={22} aria-hidden="true" />
        <div><strong>{state}</strong>{time !== undefined && <span>Checked {ago(new Date(time).toISOString())}</span>}</div>
        <Button size="s" icon={<RefreshCw size={13} />} disabled={busy} onClick={() => run(() => lookNow(link))}>Check now</Button>
      </div>
      <SetGroup>
        <SetRow icon={kind === 'folder' && !file ? <FolderIcon size={16} /> : <FileText size={16} />} title={own} hint={<span className="source-path">{where}</span>}>
          {!file && <Button size="s" aria-label={`Choose another ${kind}`} onClick={() => { close(); openListen(record, path) }}>Change…</Button>}
        </SetRow>
        {file ? <FolderChoices link={at.link} close={close} /> : <OwnChoices link={at.link} usual={at.link.usual ?? { every: LISTEN_EVERY[0], auto: false, autoWrite: false, gone: 'ask' }} />}
        {!!at.found?.big.length && !file && <SetRow icon={<CircleAlert size={16} />} title="Left out, over 5 MB" hint={at.found.big.join(', ')} />}
      </SetGroup>
      {!file && off.length > 0 && <SetGroup title="Not listening to">
        {off.map(f => <SetRow key={f} title={f}><Button size="s" disabled={busy} onClick={() => skip(f, false)}>Listen again</Button></SetRow>)}
      </SetGroup>}
    </WindowForm>
  )
}
