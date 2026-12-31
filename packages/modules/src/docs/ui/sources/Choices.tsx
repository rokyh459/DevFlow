import { DownloadCloud, Timer, Trash2 } from 'lucide-react'
import { autoOf, everyOf, sources, WHEN_GONE, type SourceLink, type Usual } from '@devflow/core/local/sources'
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
  const setGone = (v: string | null) => v !== null && run(async () => { await sources.gone(link.link, WHEN_GONE.find(g => g === v) ?? null); await lookNow(link.link) })
  return <>
    <SetRow icon={<Timer size={16} />} title="Check for changes">
      <Select size="s" className="source-every" searchable={false} label="How often to check" value={link.every === undefined ? 'usual' : String(link.every)} disabled={busy}
        options={everyOptions(usual)} onChange={setEvery} />
    </SetRow>
    <SetRow icon={<DownloadCloud size={16} />} title="When it changes">
      <Select size="s" className="source-every" searchable={false} label="What to do with a change" value={link.auto === undefined ? 'usual' : link.auto ? 'auto' : 'ask'} disabled={busy}
        options={autoOptions(usual)} onChange={setAuto} />
    </SetRow>
    <SetRow icon={<Trash2 size={16} />} title={link.kind === 'folder' ? 'When a file is deleted' : 'When it is deleted'}>
      <Select size="s" className="source-every" searchable={false} label="What to do with a deleted file" value={link.gone ?? 'usual'} disabled={busy}
        options={goneOptions(usual)} onChange={setGone} />
    </SetRow>
  </>
}

/** A file in a folder that listens goes with the folder. */
export function FolderChoices({ link, close }: { link: SourceLink; close: () => void }) {
  const folder = useRecord('folder', link.link), what = `${everyWords(everyOf(link))}, ${autoOf(link) ? 'applied automatically' : 'asks you'}`
  return (
    <SetRow icon={<Timer size={16} />} title={what} hint={folder && `From “${folder.name}”`}>
      {folder && <Button size="s" aria-label="Change it on the folder" onClick={() => { close(); openDetails(folder, link.link) }}>Change…</Button>}
    </SetRow>
  )
}
