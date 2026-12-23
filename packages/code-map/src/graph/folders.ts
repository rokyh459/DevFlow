export interface Folder {
  /** Its path; "" is the project's own folder. */
  readonly dir: string
  /** The files drawn with it: in it, and below it where no folder of its own is drawn. */
  readonly files: readonly string[]
  /** It holds folders, and enough files that those say more than a long list: opening it takes it apart. */
  readonly deep: boolean
}
/** Up to this many files are read well as a list, whatever folders they are in. */
const LIST = 14

/**
 * A project's files in at most `most` folders. The folder with the most files is taken apart into the ones in it, again
 * and again, while there is room: so a big `src` shows its parts, and a small `docs` stays one. Those in `open` are taken apart
 * as well, however many there are.
 */
export function foldersOf(paths: readonly string[], most = 36, open: ReadonlySet<string> = new Set()): Folder[] {
  const all: { dir: string; files: string[]; whole: boolean; deep?: boolean }[] = [{ dir: '', files: [...paths], whole: false }]
  let extra = 0
  for (;;) {
    const next = all.filter(f => !f.whole && (f.files.length > 3 || f.dir === '')).sort((a, b) => b.files.length - a.files.length)[0]
      ?? all.find(f => f.deep && open.has(f.dir))
    if (!next) break
    const asked = !!next.deep
    const start = next.dir ? next.dir.length + 1 : 0, own: string[] = [], below = new Map<string, string[]>()
    for (const path of next.files) {
      const end = path.indexOf('/', start)
      if (end < 0) { own.push(path); continue }
      const dir = path.slice(0, end), list = below.get(dir)
      if (list) list.push(path); else below.set(dir, [path])
    }
    const more = below.size + (own.length ? 1 : 0) - 1
    if (!below.size || (!asked && next.dir !== '' && all.length - extra + more > most)) { next.whole = true; next.deep = below.size > 0 && next.files.length > LIST; continue }
    if (asked) extra += more
    all.splice(all.indexOf(next), 1, ...(own.length ? [{ dir: next.dir, files: own, whole: true }] : []), ...[...below].map(([dir, files]) => ({ dir, files, whole: false })))
  }
  return all.filter(f => f.files.length).map(({ dir, files, deep }) => ({ dir, files, deep: !!deep })).sort((a, b) => a.dir.localeCompare(b.dir))
}

/** The end of each path that tells it from the others, two folders long at least: `features/local` for `src/features/local`. */
export function shortNames(paths: readonly string[], least = 2): Map<string, string> {
  const names = new Map<string, string>(), end = (path: string, n: number) => path.split('/').slice(-n).join('/')
  for (const path of paths) {
    let n = least
    while (n < path.split('/').length && paths.some(other => other !== path && end(other, n) === end(path, n))) n++
    names.set(path, end(path, n))
  }
  return names
}
