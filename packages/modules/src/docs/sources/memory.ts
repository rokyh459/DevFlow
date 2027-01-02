import { autoOf, autoWriteOf, goneOf, type SourceLink } from '@devflow/core/local/sources'
import { versionOfTables } from '@devflow/core/database/changes'
import { recordOf, type Checked } from './check'

/*
 * Most looks find nothing new. So the last answer is kept with what it came from: the helper's stamp of the files, and how
 * often docs changed here. While both are the same, no list of files is sent and no doc is read.
 */

const docsNow = () => versionOfTables('docs', 'folders', 'files')

/** Looked at in full this often anyhow. */
const LONGEST = 10 * 60_000
const last = new Map<string, { key: string; at: number; found: Checked | null }>()

/** What the answer for a link depends on. Null when the helper gave no stamp: then it is always looked at. */
export const keyOf = (link: SourceLink, links: SourceLink[], stamp: string | null | undefined) =>
  (stamp ? [stamp, docsNow(), autoOf(link), autoWriteOf(link), goneOf(link), links.flatMap(l => (l.kind === 'file' ? [l.link] : [])).join()].join('|') : null)
export function lastFound(link: string, key: string | null) {
  const had = last.get(link)
  return key && had?.key === key && Date.now() - had.at < LONGEST ? had : null
}
export function keep(link: string, links: SourceLink[], key: string | null, found: Checked | null) {
  if (key) last.set(link, { key, at: Date.now(), found }); else last.delete(link)
  if (last.size > links.length) for (const id of last.keys()) if (!links.some(l => l.link === id)) last.delete(id)
}

let places = { of: '', at: new Map<string, { projectId: string | null } | null>() }
/** The project of each link's doc or folder; null when it isn't here. Read again only after docs changed. */
export async function placesOf(links: SourceLink[]) {
  const now = docsNow(), at = places.of === now ? places.at : new Map<string, { projectId: string | null } | null>()
  for (const { link } of links) if (!at.has(link)) { const r = await recordOf(link); at.set(link, r && { projectId: r.projectId }) }
  places = { of: now, at }
  return at
}
