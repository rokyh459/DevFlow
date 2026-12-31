import type { Doc } from '../model/schemas'
import { isDrawing } from '../drawing/scene'

/**
 * A file shown inside a doc or a note: a picture, video or drawing (`![…](file:<id>)`, `::video{src="file:<id>"}`), or a
 * file chip (`[name](file:<id>)`). An address that isn't `file:` isn't one.
 */
const SHOWN = /(?:\]\(\s*<?|\bsrc=["']?)file:([\w-]+)/g

/** The files these docs and notes show inside themselves: they belong to the text, not beside it in a list of docs. */
export function embeddedFiles(texts: { body?: string }[]): Set<string> {
  const ids = new Set<string>()
  for (const d of texts) for (const m of (d.body ?? '').matchAll(SHOWN)) ids.add(m[1])
  return ids
}


/**
 * What a list of docs shows: every doc written in DevFlow, and the files that stand by themselves. A file shown inside a doc
 * or note, a drawing, or one put in from inside an editor (even once nothing shows it any more) is part of that text,
 * unless it was moved into a folder by hand.
 * `open`: the doc that is open, which is listed whatever it is.
 */
export function listedDocs<D extends Pick<Doc, 'id' | 'format' | 'file'>>(docs: D[], texts: { body?: string }[], open?: string): D[] {
  const inside = embeddedFiles(texts)
  return docs.filter(d => d.format !== 'file' || d.id === open || d.file?.listed || !(inside.has(d.id) || isDrawing(d.file) || d.file?.embed))
}
