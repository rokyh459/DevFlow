import React from 'react'
import { Braces, FileSpreadsheet, Hash, Sheet } from 'lucide-react'
import type { MenuEntry } from './Menu'
import { download } from './table-model'

/* Any list as a file: the formats to choose from, and the saving of one. */

const AS = [
  { kind: 'xlsx', label: 'Excel', icon: <FileSpreadsheet size={14} /> }, { kind: 'csv', label: 'CSV', icon: <Sheet size={14} /> },
  { kind: 'json', label: 'JSON', icon: <Braces size={14} /> }, { kind: 'md', label: 'Markdown table', icon: <Hash size={14} /> },
]
/** Under a heading of their own. `beside`: what the menu has already, where a second JSON would only confuse. */
export function tableFormats(heading: string, beside: MenuEntry<string>[] = []): MenuEntry<string>[] {
  const json = beside.some(f => typeof f === 'object' && 'value' in f && f.value === 'json')
  return [{ heading }, ...AS.filter(f => !(json && f.kind === 'json') && !(beside.length && f.kind === 'md')).map(({ kind, label, icon }) => ({ value: `table:${kind}`, label, icon, hint: `.${kind}` }))]
}
/** `format` is a value of tableFormats; the first row has the names. */
export async function saveRows(name: string, rows: unknown[][], format: string) {
  const { tableFile } = await import('@devflow/core/export/table'), file = tableFile(name, rows, format.slice(6) as 'xlsx')
  download(file.path, await file.read() as BlobPart, file.type!)
}
