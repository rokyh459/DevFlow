import { ulid } from 'ulid'
import type { ApiRequest } from '../model/schemas'

/** Files that requests send, kept by this browser (its Cache storage) and never in the backup: a saved request holds the name. */
export type RequestFile = NonNullable<ApiRequest['file']>
/** What the browser lets through to the helper in one go, with room for the rest of the request. */
export const MAX_FILES = 30 * 1024 * 1024
const NAME = 'devflow-api-files', at = (id: string) => `https://devflow.invalid/${id}`

export async function keepFile(file: File): Promise<RequestFile> {
  if (file.size > MAX_FILES) throw new Error(`${file.name} is too large. A request can send files of up to 30 MB.`)
  const id = ulid()
  await (await caches.open(NAME)).put(at(id), new Response(file))
  return { id, name: file.name, size: file.size, type: file.type }
}
export async function readFile(file: RequestFile): Promise<Blob> {
  const found = await (await caches.open(NAME)).match(at(file.id))
  if (!found) throw new Error(`${file.name} isn’t on this computer. Choose it again.`)
  return found.blob()
}
