import { Code2 } from 'lucide-react'
import { isLive } from '@devflow/core/model/plan'
import type { Snippet } from '@devflow/core/model/schemas'
import { searchRecords } from '@devflow/core/query'
import { db } from '@devflow/core/database/db'
import type { Entry } from '@devflow/kit/registry/search'
import { openSnippet } from './Snippets'

export async function snippetEntries(): Promise<Entry[]> {
  const [found, projects] = await Promise.all([searchRecords(['snippet']), db.projects.toArray()]), live = new Set(projects.filter(isLive).map(p => p.id))
  // What belongs to a project in Trash can't be opened.
  return found.filter(r => !r.projectId || live.has(r.projectId)).map(({ id, title, body, updatedAt, row }) => (
    { id, label: title, keys: [row.language], hint: row.language, body, at: updatedAt, icon: <Code2 size={15} />, group: 'Snippets', open: () => openSnippet(row as Snippet) }
  ))
}
