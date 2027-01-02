import { db, getKV, setKV } from '@devflow/core/database/db'
import type { FileWrite } from '@devflow/core/github/types'

/*
 * What a backup sends is written down before it goes. When the connection breaks after GitHub took it, the next one knows
 * its own changes again, and doesn't ask about them as if another device had made them.
 */
const KEY = 'backup:sent'
type Sent = Record<string, string[]>

export const sentBefore = () => getKV<Sent>(KEY, {})
export async function noteSent(before: Sent, writes: FileWrite[], shas: ReadonlyMap<string, string>) {
  const next: Sent = { ...before }
  for (const { path, content } of writes) if (content !== null) next[path] = [...new Set([...(before[path] ?? []), shas.get(path)!])]
  await setKV(KEY, next)
}
export const clearSent = () => db.kv.delete(KEY)
