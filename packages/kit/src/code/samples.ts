import type { FileContent } from '@devflow/core/github/reads'

/** Lines of code to stand in for a file that is still read. */
export const WORDS = ['export const list = await read(path)', 'for (const item of list) {', '  if (item.done) continue', '  show(item, { at: now })', '}', '', 'return list.length']
export const FILE = (path: string): FileContent & { text: string } => ({ path, sha: '', size: 1200, base64: null, text: Array.from({ length: 24 }, (_, i) => WORDS[i % WORDS.length]).join('\n') })
