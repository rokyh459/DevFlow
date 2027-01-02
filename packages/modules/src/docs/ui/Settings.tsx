import { DownloadCloud, HardDriveDownload, Timer, Trash2 } from 'lucide-react'
import { getUsual, LISTEN_EVERY, setUsual, USUAL_KEY, WHEN_GONE, type Usual } from '@devflow/core/local/sources'
import { useStored } from '@devflow/kit/data/format'
import { useBusy } from '@devflow/kit/data/hooks'
import { resetSetting } from '@devflow/kit/settings/reset'
import { Select, Switch } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { everyOptions, goneOptions } from './sources/words'
import './sources/sources.css'

const FIRST: Usual = { every: LISTEN_EVERY[0], auto: false, autoWrite: false, gone: WHEN_GONE[0] }

/** Settings → Docs: how the files and folders are followed that docs listen to, unless one has its own choice. */
export function DocsPanel() {
  const usual = useStored(getUsual, key => key === USUAL_KEY), [busy, run] = useBusy()
  const set = (change: Partial<Usual>) => run(() => setUsual(change))
  /** Puts one back to how it came; nothing while it is. */
  const reset = (name: string, key: keyof Usual) => !usual || usual[key] === FIRST[key] ? undefined
    : resetSetting(name, () => setUsual({ [key]: FIRST[key] }), () => setUsual({ [key]: usual[key] }))
  return (
    <SetSection id="docs" title="Docs">
      <SetGroup title="Files your docs listen to">
        <SetRow id="docs-check" icon={<Timer size={16} />} title="Check for changes" onReset={reset('Check for changes', 'every')}>
          {usual && <Select size="s" className="source-every" searchable={false} label="How often to check by default" value={String(usual.every)} disabled={busy}
            options={everyOptions()} onChange={v => v !== null && set({ every: Number(v) })} />}
        </SetRow>
        <SetRow id="docs-apply" icon={<DownloadCloud size={16} />} title="Apply changes automatically" hint="Except conflicts" onReset={reset('Apply changes automatically', 'auto')}>
          {usual && <Switch label="Apply changes automatically" checked={usual.auto} disabled={busy} onChange={auto => set({ auto })} />}
        </SetRow>
        <SetRow id="docs-write" icon={<HardDriveDownload size={16} />} title="Update files automatically" hint="When their doc changes in DevFlow. Except conflicts"
          onReset={reset('Update files automatically', 'autoWrite')}>
          {usual && <Switch label="Update files automatically" checked={usual.autoWrite} disabled={busy} onChange={autoWrite => set({ autoWrite })} />}
        </SetRow>
        <SetRow id="docs-gone" icon={<Trash2 size={16} />} title="When a file is deleted" onReset={reset('When a file is deleted', 'gone')}>
          {usual && <Select size="s" className="source-every" searchable={false} label="What to do with deleted files by default" value={usual.gone} disabled={busy}
            options={goneOptions()} onChange={v => { const gone = WHEN_GONE.find(g => g === v); if (gone) void set({ gone }) }} />}
        </SetRow>
      </SetGroup>
    </SetSection>
  )
}
