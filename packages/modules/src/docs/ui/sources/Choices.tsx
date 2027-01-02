import { DownloadCloud, HardDriveDownload, Timer, Trash2 } from 'lucide-react'
import { autoOf, autoWriteOf, everyOf, sources, WHEN_GONE, type SourceLink, type Usual } from '@devflow/core/local/sources'
import { useBusy, useRecord } from '@devflow/kit/data/hooks'
import { Button, Select } from '@devflow/ui'
import { SetRow } from '@devflow/ui/SettingRows'
import { openDetails } from './open'
import { lookNow } from './store'
import { autoOptions, everyOptions, everyWords, goneOptions } from './words'

/** How often it is checked and what is done with a change: as Settings says, or its own. */
export function OwnChoices({ link, usual }: { link: SourceLink; usual: Usual }) {
  const [busy, run] = useBusy()
  const setEvery = (v: string | null) => v !== null && run(async () => { await sources.every(link.link, v === 'usual' ? null : Number(v)); await lookNow() })
  const setAuto = (v: string | null) => v !== null && run(async () => { await sources.auto(link.link, v === 'usual' ? null : v === 'auto'); await lookNow(link.link) })
  const setWrite = (v: string | null) => v !== null && run(async () => { await sources.autoWrite(link.link, v === 'usual' ? null : v === 'auto'); await lookNow(link.link) })
  const setGone = (v: string | null) => v !== null && run(async () => { await sources.gone(link.link, WHEN_GONE.find(g => g === v) ?? null); await lookNow(link.link) })
  return <>
    <SetRow icon={<Timer size={16} />} title="Check for changes">
      <Select size="s" className="source-every" searchable={false} label="How often to check" value={link.every === undefined ? 'usual' : String(link.every)} disabled={busy}
        options={everyOptions(usual)} onChange={setEvery} />
    </SetRow>
    <SetRow icon={<DownloadCloud size={16} />} title="Changes here">
      <Select size="s" className="source-every" searchable={false} label="What to do with a change" value={link.auto === undefined ? 'usual' : link.auto ? 'auto' : 'ask'} disabled={busy}
        options={autoOptions(usual.auto)} onChange={setAuto} />
    </SetRow>
    <SetRow icon={<HardDriveDownload size={16} />} title="Changes in DevFlow">
      <Select size="s" className="source-every" searchable={false} label="What to do with a change in DevFlow" disabled={busy}
        value={link.autoWrite === undefined ? 'usual' : link.autoWrite ? 'auto' : 'ask'} options={autoOptions(usual.autoWrite)} onChange={setWrite} />
    </SetRow>
    <SetRow icon={<Trash2 size={16} />} title={link.kind === 'folder' ? 'When a file is deleted' : 'When it is deleted'}>
      <Select size="s" className="source-every" searchable={false} label="What to do with a deleted file" value={link.gone ?? 'usual'} disabled={busy}
        options={goneOptions(usual)} onChange={setGone} />
    </SetRow>
  </>
}

/** What is applied without asking: nothing, what changed here, what changed in DevFlow, or both. */
const HOW = ['asks you', 'changes here applied automatically', 'changes in DevFlow applied automatically', 'applied automatically']
/** A file in a folder that listens goes with the folder. */
export function FolderChoices({ link, close }: { link: SourceLink; close: () => void }) {
  const folder = useRecord('folder', link.link), what = `${everyWords(everyOf(link))}, ${HOW[Number(autoOf(link)) + 2 * Number(autoWriteOf(link))]}`
  return (
    <SetRow icon={<Timer size={16} />} title={what} hint={folder && `From “${folder.name}”`}>
      {folder && <Button size="s" aria-label="Change it on the folder" onClick={() => { close(); openDetails(folder, link.link) }}>Change…</Button>}
    </SetRow>
  )
}
