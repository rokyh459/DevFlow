import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Which keys a project's .env files have, and which ones are missing. Only names of keys leave here, never a value, and
 * nothing about one either.
 */
export const EXAMPLES = ['.env.example', '.env.sample', '.env.template', '.env.dist'], OWN = ['.env', '.env.local']
export const MAX_BYTES = 256 * 1024
const MAX_PLACES = 40

/**
 * The keys in the text of a .env file, each with its lines (`from` up to `to`) and what stands after its `=`. A value may go
 * on over more lines (a private key does), and what is in there can look like a name with a value: quotes are followed to
 * their end, and a key pasted without quotes to its END line. `open`: one was never closed, so nothing after it is known.
 */
export function entriesOf(text) {
  const entries = [], lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  let open = false
  for (let i = 0; i < lines.length; i++) {
    const [, key, rest] = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]{0,99})\s*=\s*(.*)$/.exec(lines[i]) ?? []
    const from = i, value = key ? rest : lines[i], quote = key && /^["'`]/.exec(value)?.[0]
    if (quote) {
      const ends = s => { for (let n = 0; n < s.length; n++) { if (s[n] === '\\' && quote === '"') n++; else if (s[n] === quote) return true } return false }
      // One that is never closed: what comes after can't be told from its value, so nothing more is read.
      if (!ends(value.slice(1))) { do i++; while (i < lines.length && !ends(lines[i])) }
    } else if (/-----BEGIN /.test(value) && !/-----END /.test(value)) { do i++; while (i < lines.length && !/-----END /.test(lines[i])) }
    if (i >= lines.length) open = true
    if (key) entries.push({ key, from, to: Math.min(i + 1, lines.length), raw: [rest, ...lines.slice(from + 1, i + 1)].join('\n').trimEnd() })
  }
  return { entries, lines, open }
}
export const keysOf = text => new Set(entriesOf(text).entries.map(e => e.key))

const read = file => {
  let size
  try { const s = statSync(file); if (!s.isFile()) return null; size = s.size } catch { return null }
  if (size > MAX_BYTES) throw new Error(`${path.basename(file)} is too large to be a file of settings.`)
  try { return keysOf(readFileSync(file, 'utf8')) } catch { throw new Error(`${path.basename(file)} can’t be read.`) }
}
const both = sets => new Set(sets.flatMap(s => [...s]))

/** The folder itself and those in it, two deep, that have an example or a .env. */
export function env(root) {
  const places = []
  const look = (dir, depth) => {
    if (places.length >= MAX_PLACES) return
    let list = []
    try { list = readdirSync(dir, { withFileTypes: true }) } catch { return }
    const names = new Set(list.map(e => e.name)), example = EXAMPLES.find(n => names.has(n)) ?? null, own = OWN.filter(n => names.has(n))
    if (example || own.length) {
      const at = { dir: path.relative(root, dir).split(path.sep).join('/'), example, files: own }
      try {
        const wanted = example ? read(path.join(dir, example)) ?? new Set() : new Set(), has = both(own.map(n => read(path.join(dir, n)) ?? new Set()))
        places.push({ ...at, count: has.size, missing: [...wanted].filter(k => !has.has(k)), extra: example ? [...has].filter(k => !wanted.has(k)) : [] })
      } catch (e) { places.push({ ...at, count: 0, missing: [], extra: [], error: e.message }) }
    }
    if (depth === 2) return
    // Folders only, not links: those may lead out of the project.
    for (const e of list) if (e.isDirectory() && !e.name.startsWith('.') && !/^(node_modules|dist|build|vendor|target|coverage)/.test(e.name)) look(path.join(dir, e.name), depth + 1)
  }
  look(root, 0)
  return { places }
}
