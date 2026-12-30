import type { Doc } from '@devflow/core/model/schemas'
import { act } from '../../data/hooks'
import { drawingName } from '@devflow/core/drawing/scene'
import { bytesToBase64 } from '@devflow/core/b64'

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
  const made = await act('doc.attach', { projectId: doc.projectId, folderId: doc.folderId ?? null, name: drawingName(doc.title), mime: 'image/svg+xml', data }, { quiet: true })
  return made?.id ?? null
}
