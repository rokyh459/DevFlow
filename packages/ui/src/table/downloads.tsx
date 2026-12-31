import { Download, Files } from 'lucide-react'
import { saveRows, tableFormats } from '../table-files'
import { tableRows, type TableColumn } from '../table-model'
import type { BulkAction, DataTableProps } from './types'

/** The bulk actions with a download that has the table's own formats too. */
export function actionsFor<T>({ bulkActions, exportName, label }: DataTableProps<T>, visible: TableColumn<T>[], which: T[], some: boolean): BulkAction<T>[] {
  const list = bulkActions?.(which) ?? [], own = list.find(a => a.id === 'download')
  const all: BulkAction<T> = {
    id: 'download', label: 'Download', icon: <Download size={15} />, ...own,
    formats: [...(own ? own.formats?.length ? own.formats : [{ value: '', label: 'Files as they are', icon: <Files size={14} /> }] : []), ...tableFormats(some ? 'The selected rows' : 'This list', own?.formats)],
    run: (r, clear, format = '') => { if (format.startsWith('table:')) void saveRows(`${exportName ?? label}${some ? ' (selected)' : ''}`, tableRows(r, visible), format); else own?.run(r, clear, format || undefined) },
  }
  return own ? list.map(a => (a === own ? all : a)) : [...list, all]
}
