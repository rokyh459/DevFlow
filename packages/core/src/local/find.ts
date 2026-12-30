/** What is written in the folder picker: a folder to list, and what to find in it. */

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const bare = (path: string) => path.replace(/(?<=[^\\/:])[\\/]+$/, '')

/**
 * `at` is the folder that is listed now. Written out whole it is itself; what comes after its last slash is looked for in
 * what comes before; words without a slash are looked for right here.
 */
export function readPath(text: string, at: string): { dir: string; find: string } {
  const t = text.trim()
  if (!t || bare(t) === bare(at)) return { dir: at, find: '' }
  if (t === '~') return { dir: t, find: '' }
  const cut = Math.max(t.lastIndexOf('/'), /^([a-z]:)?\\|^~\\|^[a-z]:/i.test(t) ? t.lastIndexOf('\\') : -1)
  if (cut < 0) return { dir: at, find: t }
  // The slash of a disk (/ or C:\) is part of its name.
  const dir = t.slice(0, cut)
  return { dir: !dir || /^[a-z]:$/i.test(dir) ? t.slice(0, cut + 1) : bare(dir), find: t.slice(cut + 1) }
}

/** The folders with these letters: names that start with them first, then those with a word that does, then the rest. */
export function findFolders<T extends { name: string }>(folders: T[], find: string): T[] {
  const q = fold(find.trim())
  if (!q) return folders
  const rank = (name: string) => { const n = fold(name), i = n.indexOf(q); return i < 0 ? 9 : n === q ? 0 : i === 0 ? 1 : n.split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(q)) ? 2 : 3 }
  return folders.map(f => ({ f, r: rank(f.name) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r).map(x => x.f)
}
