import { createHash } from 'node:crypto'
import { Inputs } from './analyzer/analyzer/inputs.js'

/** Goes up when a scan writes something else for the same files: a map from before it is made again. */
export const SCAN = 1

/** Says which files a map was made from. Another file, or a changed one, gives another stamp. */
export async function stampOf(root: string): Promise<string> {
  const hash = createHash('sha256').update(`${SCAN}`)
  for (const f of await Inputs.of(root)) hash.update(`${f.local}\0${f.size}\0${f.mtime}\n`)
  return hash.digest('hex').slice(0, 32)
}

/** Whether a scan reads a file with this path. For a commit, whose files are picked before they are written. */
export const reads = (local: string) => Inputs.accepts(local.split('/').pop() ?? '')
