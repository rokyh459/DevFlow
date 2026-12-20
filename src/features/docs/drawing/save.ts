import type { Doc } from '../../../core/model/schemas'
import { act } from '../../../app/hooks'
import { drawingName } from '../../../core/drawing/scene'
import { bytesToBase64 } from '../../../core/github/client'

export const svgData = (svg: string) => bytesToBase64(new TextEncoder().encode(svg))

/**
 * Keeps a drawing with the doc's project: in place of the one it was opened from when that is in the GitHub backup,
 * else as a new file. Returns the file's id, or null when it couldn't be kept (the action says why).
 */
export async function keepDrawing(doc: Pick<Doc, 'title' | 'projectId' | 'folderId'>, svg: string, replacing?: { id: string; store?: string } | null) {
  const data = svgData(svg)
  if (replacing && (replacing.store ?? 'github') === 'github') {
    const ok = await act('doc.replaceFile', { id: replacing.id, data, mime: 'image/svg+xml' }, { quiet: true })
    return ok ? replacing.id : null
  }
  const made = await act<Doc>('doc.attach', { projectId: doc.projectId, folderId: doc.folderId ?? null, name: drawingName(doc.title), mime: 'image/svg+xml', data }, { quiet: true })
  return made?.id ?? null
}
