import { FileDown, FileUp, MoreHorizontal, Settings } from 'lucide-react'
import type { MoneyEntry } from '@devflow/core/model/schemas'
import { navigate } from '@devflow/kit/routing/router'
import { IconButton, Menu } from '@devflow/ui'
import type { MoneyData } from './data'
import { saveCsv } from './download'
import { openImport } from './ImportForm'

type Pick = 'import' | 'download' | 'settings'
/** What both pages have in their menu. `entries`: what is shown, which is what is downloaded. */
export const More = ({ data, entries = data?.entries }: { data: MoneyData | undefined; entries?: readonly MoneyEntry[] }) => (
  <Menu label="More" placement="bottom-end"
    onPick={(v: Pick) => (v === 'import' ? openImport({}) : v === 'settings' ? navigate('settings/expenses') : data && entries && saveCsv(data, entries))}
    items={[{ value: 'import', label: 'Import a bank file', icon: <FileDown size={14} /> },
      { value: 'download', label: 'Download as CSV', icon: <FileUp size={14} />, disabled: !entries?.length }, 'divider',
      { value: 'settings', label: 'Settings', icon: <Settings size={14} /> }]}
    trigger={p => <IconButton small label="More" {...p}><MoreHorizontal size={16} /></IconButton>} />
)
