import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { entriesOf, EXAMPLES, MAX_BYTES } from './env.js'
import { git, rootOf } from './git.js'

/**
 * Puts keys in a .env of a linked folder. The values come from DevFlow's Passwords, so it is careful with where they land:
 * only a file git ignores, in a real folder of the project, never through a link. It says names, never a value.
 */
const FILE = /^\.env(\.[A-Za-z0-9_-]{1,40}){0,3}$/, NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/, MOST = 1000

function placeOf(folder, dir) {
  if (typeof dir !== 'string' || dir.includes('\0') || path.isAbsolute(dir)) throw new Error('That isn’t a folder of this project.')
  const root = realpathSync(folder), at = path.resolve(root, dir), inside = path.relative(root, at)
  if (inside.split(path.sep).includes('..') || path.isAbsolute(inside)) throw new Error('That isn’t a folder of this project.')
  let real
  try { real = realpathSync(at) } catch { throw new Error(`There is no folder ${dir}.`) }
  if (real !== at || !lstatSync(at).isDirectory()) throw new Error('That folder is a link to somewhere else. Choose the real one.')
  return at
}

/** Git would commit it, or can't say that it wouldn't. A folder without git has nothing that commits it. */
async function ignored(at, file) {
  const root = await rootOf(at)
  if (!root) {
    for (let up = at; ; up = path.dirname(up)) {
      if (existsSync(path.join(up, '.git'))) throw new Error('Git can’t be asked whether it ignores this file, so nothing was written.')
      if (up === path.dirname(up)) return
    }
  }
  // Where .env and .Env are one file, git may have it under the other name.
  const known = await git(at, ['ls-files', '--', `:(icase)${file}`])
  if (known.trim()) throw new Error(`Git has ${file} already, so it would be committed. Take it out of the repo first.`)
  // Says nothing for a file that is committed already, also when a rule ignores it.
  const said = await git(at, ['check-ignore', '--', file]).catch(() => '')
  if (!said.trim()) throw new Error(`Git doesn’t ignore ${file} here, so it could be committed. Add it to .gitignore first.`)
}

function current(where, file) {
  let seen
  try { seen = lstatSync(where) } catch (e) { if (e.code === 'ENOENT') return ''; throw new Error(`${file} can’t be read.`) }
  if (!seen.isFile() || seen.nlink > 1) throw new Error(`${file} is a link, so nothing was written.`)
  if (seen.size > MAX_BYTES) throw new Error(`${file} is too large to be a file of settings.`)
  return readFileSync(where, 'utf8')
}

/** Each value comes as it stands in the file, in its quotes: it has to be one value and nothing after it. */
function checked(set) {
  const all = Object.entries(set && typeof set === 'object' ? set : {})
  if (!all.length || all.length > MOST) throw new Error('There is nothing to write.')
  for (const [name, raw] of all) {
    const { entries, lines, open } = NAME.test(name) && typeof raw === 'string' && !raw.includes('\0') && !raw.includes('\r') ? entriesOf(`${name}=${raw}`) : { entries: [] }
    if (open || entries.length !== 1 || entries[0].to !== lines.length) throw new Error(`${NAME.test(name) ? name : 'A key'} can’t be written in a .env.`)
  }
  return new Map(all)
}

export async function envWrite(folder, { dir, file, set, look }) {
  if (typeof file !== 'string' || !FILE.test(file) || EXAMPLES.includes(file)) throw new Error('Choose a .env file that isn’t an example.')
  const wanted = checked(set), at = placeOf(folder, dir ?? ''), where = path.join(at, file)
  await ignored(at, file)
  const text = current(where, file), { entries, lines, open } = entriesOf(text), had = new Map(entries.map(e => [e.key, e.raw]))
  if (open) throw new Error(`${file} has a value whose quotes are never closed. Mend it first.`)
  const names = [...wanted.keys()], answer = {
    added: names.filter(n => !had.has(n)), changed: names.filter(n => had.has(n) && had.get(n) !== wanted.get(n)), same: names.filter(n => had.get(n) === wanted.get(n)),
    kept: [...had.keys()].filter(n => !wanted.has(n)).length,
  }
  if (look || !answer.added.length && !answer.changed.length) return answer
  const out = []
  let next = 0
  for (const e of entries) {
    out.push(...lines.slice(next, e.from))
    // Its own `export` stays before it.
    if (wanted.has(e.key)) out.push(`${/^\s*export\s/.test(lines[e.from]) ? 'export ' : ''}${e.key}=${wanted.get(e.key)}`)
    else out.push(...lines.slice(e.from, e.to))
    next = e.to
  }
  out.push(...lines.slice(next))
  while (out.length && !out.at(-1).trim()) out.pop()
  const eol = /\r\n/.test(text) ? '\r\n' : '\n', whole = [...out, ...answer.added.map(n => `${n}=${wanted.get(n)}`)].join('\n').split('\n').join(eol) + eol
  // Beside it and then in its place: whole, or not at all. `wx` never follows a link that is there. For this person alone.
  const mine = path.join(at, `${file}.${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(mine, whole, { mode: 0o600, flag: 'wx' })
    if (placeOf(folder, dir ?? '') !== at || current(where, file) !== text) throw new Error(`${file} was changed in the meantime. Try again.`)
    renameSync(mine, where)
  } catch (e) { rmSync(mine, { force: true }); throw e }
  return answer
}
