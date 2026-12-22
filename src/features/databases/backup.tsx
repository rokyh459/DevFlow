import React from 'react'
import { DatabaseBackup, FileUp, Plus, Replace, Rows3, TableProperties } from 'lucide-react'
import { db, type DbServer, type TableRef } from '../../core/databases/client'
import { openForm } from '../../app/FormDialog'
import { fileSize } from '../../app/format'
import { useUi } from '../../app/state'
import { refreshDb } from './shared'

/** Backing up to Downloads and restoring from a file, for every kind of database. The helper does the work (db/backup.js) and says how far it is. */

const tell = (text: string) => useUi.getState().toast({ text })
const nameOf = (server: DbServer, database: string) => (server.engine === 'sqlite' ? server.name : database)

export function backUp(server: DbServer, database: string, table?: TableRef) {
  const lite = server.engine === 'sqlite', mongo = server.engine === 'mongodb'
  const [one, many, rows] = mongo ? ['Collection', 'Collections', 'documents'] : ['Table', 'Tables', 'rows']
  openForm({
    title: `Back up ${table?.table ?? nameOf(server, database)}`, icon: <DatabaseBackup size={16} />, submitLabel: 'Back up',
    description: lite ? 'Saves a copy of the file to your Downloads folder.' : mongo ? 'Saves an archive to your Downloads folder. mongorestore can read it too.' : 'Saves a .sql file to your Downloads folder.',
    fields: lite ? [] : [{ key: 'what', label: 'What to save', type: 'choice', initial: 'all', options: [
      { value: 'all', label: `${table ? one : many} and ${rows}`, description: table ? 'Its structure and all its data.' : 'Their structure and all their data.', icon: <Rows3 size={16} /> },
      { value: 'structure', label: `${table ? one : many} only`, description: `${table ? 'Its' : 'Their'} ${mongo ? 'settings' : 'columns'} and indexes, with no data.`, icon: <TableProperties size={16} /> },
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
    const keep = 'What is here now is saved to your Downloads folder first.'
    openForm({
      title: `Restore into ${nameOf(server, database)}`, icon: <FileUp size={16} />, submitLabel: 'Restore', danger: true,
      description: `From ${file.name} (${fileSize(file.size)}).${copy ? ` It takes the place of everything in this database. ${keep}` : ''}`,
      fields: copy ? [] : [{ key: 'how', label: 'What is here already', type: 'choice', initial: 'add', options: [
        { value: 'add', label: 'Keep it, and add the file', icon: <Plus size={16} />, description: server.engine === 'mysql' || server.engine === 'mariadb' ? 'Tables in the file replace those with the same name. Other tables stay.'
          : `If a ${server.engine === 'mongodb' ? 'collection' : 'table'} in the file is already here, nothing is changed.` },
        { value: 'replace', label: 'Replace everything with the file', icon: <Replace size={16} />, description: `Whatever isn’t in the file is gone afterwards. ${keep}` },
      ] }],
      onSubmit: async ({ how }, say) => {
        const { saved } = await db.restore(server, database, file, copy || how === 'replace', say).finally(refreshDb)
        tell(`Restored ${file.name}${saved ? `. What was here before is in ${saved}` : ''}`)
      },
    })
  }
  input.click()
}
