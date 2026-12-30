import React from 'react'
import { DatabaseBackup, FileUp, Plus, Replace, Rows3, TableProperties } from 'lucide-react'
import { db, type DbServer, type TableRef } from '@devflow/core/databases/client'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { fileSize } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { refreshDb } from '@devflow/kit/computer/shared'

/** Backing up to Downloads and restoring from a file, for every kind of database. The helper does the work (db/backup.js) and says how far it is. */

const tell = (text: string) => useUi.getState().toast({ text })
const nameOf = (server: DbServer, database: string) => (server.engine === 'sqlite' ? server.name : database)

export function backUp(server: DbServer, database: string, table?: TableRef) {
  const lite = server.engine === 'sqlite', mongo = server.engine === 'mongodb'
  const [one, many, rows] = mongo ? ['Collection', 'Collections', 'documents'] : ['Table', 'Tables', 'rows']
  openForm({
    title: `Back up ${table?.table ?? nameOf(server, database)}`, icon: <DatabaseBackup size={16} />, submitLabel: 'Back up',
    description: lite ? 'Saved to Downloads.' : mongo ? 'Saved to Downloads. Works with mongorestore.' : 'Saved to Downloads.',
    fields: lite ? [] : [{ key: 'what', label: 'What to save', type: 'choice', initial: 'all', options: [
      { value: 'all', label: `${table ? one : many} and ${rows}`, description: table ? 'Its structure and all its data.' : 'Their structure and all their data.', icon: <Rows3 size={16} /> },
      { value: 'structure', label: `${table ? one : many} only`, description: 'No data.', icon: <TableProperties size={16} /> },
    ] }],
    onSubmit: async ({ what }, say) => {
      say('Backing up…')
      const { file, size, left } = await db.backup(server, database, { data: what !== 'structure', ...table })
      tell(`Saved ${file} (${fileSize(size)})${left ? `, without ${left}` : ''}`)
    },
  })
}

const ACCEPT: Partial<Record<DbServer['engine'], string>> = { sqlite: '.sqlite,.sqlite3,.db,.db3,.sql,.gz', postgres: '.sql,.gz,.dump,.backup,.pgdump,.tar', mongodb: '.archive,.gz' }

/** Asks for a file, then whether it joins what is in the database or takes its place. */
export function restore(server: DbServer, database: string) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = ACCEPT[server.engine] ?? '.sql,.gz'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    const copy = server.engine === 'sqlite' && (await file.slice(0, 15).text().catch(() => '')) === 'SQLite format 3'
    const keep = 'A copy goes to Downloads first.'
    openForm({
      title: `Restore into ${nameOf(server, database)}`, icon: <FileUp size={16} />, submitLabel: 'Restore', danger: true,
      description: `From ${file.name} (${fileSize(file.size)}).${copy ? ` Replaces this database. ${keep}` : ''}`,
      fields: copy ? [] : [{ key: 'how', label: 'What is here already', type: 'choice', initial: 'add', options: [
        { value: 'add', label: 'Keep it, and add the file', icon: <Plus size={16} />, description: server.engine === 'mysql' || server.engine === 'mariadb' ? 'Tables with the same name are replaced.'
          : 'Stops if any name already exists.' },
        { value: 'replace', label: 'Replace everything with the file', icon: <Replace size={16} />, description: `Removes what isn’t in the file. ${keep}` },
      ] }],
      onSubmit: async ({ how }, say) => {
        const { saved } = await db.restore(server, database, file, copy || how === 'replace', say).finally(refreshDb)
        tell(`Restored ${file.name}${saved ? `. What was here before is in ${saved}` : ''}`)
      },
    })
  }
  input.click()
}
