import type { Doc } from '../model/schemas'

/** A picture, video or drawing shown inside a doc: `![…](file:<id>)`, `::video{src="file:<id>"}`. A plain link to a file isn't one. */
const SHOWN = /(?:!\[(?:\\.|[^\]\\])*\]\(\s*<?|\bsrc=["']?)file:([\w-]+)/g

/** The files these docs show inside themselves: they belong to the doc, not beside it in a list of docs. */
export function embeddedFiles(docs: Pick<Doc, 'body'>[]): Set<string> {
  const ids = new Set<string>()
  for (const d of docs) for (const m of (d.body ?? '').matchAll(SHOWN)) ids.add(m[1])
  return ids
}
