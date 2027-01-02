import { textOf } from '@devflow/core/actions/entities/sources'
import { ActionError } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { bytesOf } from '@devflow/core/google/files'
import type { Doc } from '@devflow/core/model/schemas'
import { gitBlobSha } from '@devflow/core/sync/paths'

/* What a doc says, as the bytes of a file, and the other way round. */

/** Undefined when DevFlow doesn't have it here: it is kept in Google, or hasn't come from the backup yet. */
export async function bytesOfDoc(doc: Doc): Promise<Uint8Array | undefined> {
  if (doc.format !== 'file') return new TextEncoder().encode(doc.body)
  if ((doc.file?.store ?? 'github') !== 'github') return undefined
  const row = await db.files.get(doc.id)
  return row && base64ToBytes(row.data)
}

/** Every change to a doc gives it another time, so a version is counted once. */
const known = new Map<string, string>()
const KEEP = 10_000
export async function versionOfDoc(doc: Doc): Promise<string | undefined> {
  const key = `${doc.id}:${doc.updatedAt}:${doc.format}:${doc.file?.size ?? doc.body.length}`, had = known.get(key)
  if (had) return had
  const bytes = await bytesOfDoc(doc)
  if (!bytes) return undefined
  const sha = await gitBlobSha(bytes)
  known.set(key, sha)
  if (known.size > KEEP) known.delete(known.keys().next().value!)
  return sha
}

/** As text with one kind of line end, or null when it isn't text. */
export function asText(bytes: Uint8Array): string | null {
  if (bytes.subarray(0, 8000).includes(0)) return null
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return null }
  return textOf(bytes)
}

/** A text for a file, with the line ends and the mark at its start that the file has now. */
export function likeFile(text: string, file: Uint8Array | null): Uint8Array {
  const now = file ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(file) : ''
  const windows = now.includes('\r\n') && !/[^\r]\n/.test(now)
  return new TextEncoder().encode(`${now.startsWith('\uFEFF') ? '\uFEFF' : ''}${windows ? text.replace(/\r?\n/g, '\r\n') : text}`)
}

/** A doc as the file it is, wherever it is kept. Fails with what to do when it isn't here. */
export async function attached(id: string): Promise<{ doc: Doc; bytes: Uint8Array; name: string }> {
  const doc = await db.docs.get(id)
  if (!doc || doc.deletedAt) throw new ActionError('There is no such doc, or it is in Trash.', 'not_found')
  if (doc.format !== 'file') return { doc, bytes: new TextEncoder().encode(doc.body), name: doc.title }
  const kept = (doc.file?.store ?? 'github') === 'github' && !doc.file?.linked
  if (kept && !await db.files.get(id)) throw new ActionError('Its contents haven’t come from the backup yet. Try again once DevFlow has synced.', 'conflict')
  return { doc, bytes: await bytesOf(doc), name: doc.file?.name ?? doc.title }
}
