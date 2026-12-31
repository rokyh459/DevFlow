import { useLiveQuery } from 'dexie-react-hooks'
import type { Scope } from '@devflow/kit/data/hooks'
import { db } from '@devflow/core/database/db'
import { DocPage } from './DocPage'

/** A doc opened from the page of all docs: shown with its project's actions, beside all the docs that page lists. */
export function AllDocsDoc({ id, scope }: { id: string; scope: Scope }) {
  // Read together: until another doc's project is known, the doc that was open stays.
  const found = useLiveQuery(async () => {
    const at = (await db.docs.get(id))?.projectId
    return { id, project: (at && await db.projects.get(at)) || null }
  }, [id])
  return found ? <DocPage project={found.project} id={found.id} scope={scope} /> : null
}
