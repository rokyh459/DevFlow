import { useRef } from 'react'
import { Archive, Download, History, Upload } from 'lucide-react'
import { missingFrom, readExport } from '@devflow/core/actions/importData'
import { db } from '@devflow/core/database/db'
import { getRings } from '@devflow/core/secrets/store'
import { ENTITY_META, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { download, plural } from '@devflow/kit/data/format'
import { act } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import { openDownload } from '@devflow/kit/downloads/DownloadForm'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { href } from '@devflow/kit/routing/router'
import { Button, ButtonLink } from '@devflow/ui'
import { SetGroup, SetRow } from '@devflow/ui/SettingRows'
import { DeleteData } from './DeleteData'

/** Settings → Storage: what was done, and everything in or out as files. */
export function YourData() {
  const exportJson = async () => {
    const out: Record<string, unknown> = { format: 'devflow-export', version: 3, exportedAt: new Date().toISOString() }
    for (const t of ENTITY_TYPES) out[ENTITY_META[t].table] = await db.entityTable(t).toArray()
    out.files = await db.files.toArray()
    // Passwords leave encrypted, as they are here: these are what the master password opens.
    out.passwordKeys = await getRings()
    download(`devflow-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out, null, 2), 'application/json')
  }
  const picker = useRef<HTMLInputElement>(null)
  const importJson = async (file: File) => {
    const toast = useUi.getState().toast
    try {
      const data = readExport(await file.text()), { records, count, here } = await missingFrom(data)
      const broken = data.broken ? ` ${plural(data.broken, 'entry', 'entries')} can’t be read and ${data.broken === 1 ? 'is' : 'are'} left out.` : ''
      if (!count) return toast({ text: `Everything in ${file.name} is here already.${broken}` })
      openForm({ title: `Import ${file.name}?`, fields: [], submitLabel: `Add ${plural(count, 'item')}`, icon: <Upload size={16} />,
        description: `Adds ${plural(count, 'item')}. Nothing you have changes.${broken}`,
        onSubmit: async () => { await act('data.import', { records, files: data.files, rings: data.rings }, { throws: true }) } })
    } catch (e) { toast({ text: (e as Error).message, tone: 'error' }) }
  }
  return (
    <SetGroup id="your-data" title="Your data">
      <SetRow id="activity" icon={<History size={16} />} title="Activity"><ButtonLink size="s" href={href('activity')}>Open</ButtonLink></SetRow>
      <SetRow id="download" icon={<Download size={16} />} title="Download files" hint="Files you can open anywhere"><Button size="s" onClick={() => void openDownload()}>Download…</Button></SetRow>
      <SetRow id="export" icon={<Archive size={16} />} title="Export" hint="One JSON file"><Button size="s" onClick={exportJson}>Export</Button></SetRow>
      <SetRow id="import" icon={<Upload size={16} />} title="Import" hint="From an exported JSON file">
        <Button size="s" onClick={() => picker.current?.click()}>Import</Button>
        <input ref={picker} type="file" accept="application/json,.json" hidden aria-label="Exported file" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f) }} />
      </SetRow>
      <DeleteData />
    </SetGroup>
  )
}
