import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expand } from './localFiles.js'

/*
 * skill_project: DevFlow knows the skills but can't touch files on this computer, so this reads what a project has, lets
 * DevFlow work out the files to write, and writes them. What comes back is checked here again: only the folders skills
 * are kept in, only inside the project, and never through a link that leads out of it.
 */

const DOCS = 'docs/ai/skills'
const HOMES = ['.claude/skills', '.agents/skills']
const AGENTS = 'AGENTS.md'
const MAX_FILE = 5_000_000

const stat = file => { try { return lstatSync(file) } catch { return null } }
/** The way git names a file's contents. */
export const blobSha = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex')

/** The root of the git repo a folder is in. */
export function projectRoot(from) {
  const start = path.resolve(expand(from))
  if (!stat(start)?.isDirectory() && !existsSync(start)) throw new Error(`There is no folder ${start}.`)
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) return dir
    if (dir === path.dirname(dir)) throw new Error(`${start} isn’t in a git repo. Pass the project’s folder as path.`)
  }
}

/** origin's owner/name on GitHub, or null. Worktrees and submodules keep their config elsewhere; for them it stays unknown. */
export function remoteOf(root) {
  try {
    const config = readFileSync(path.join(root, '.git', 'config'), 'utf8')
    const url = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(config)?.[1] ?? ''
    return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1] ?? null
  } catch { return null }
}

/** Throws when a link is on the way to a file: what is written there could land anywhere. */
function noLinks(root, rel) {
  let at = root
  for (const part of rel.split('/')) {
    at = path.join(at, part)
    const s = stat(at)
    if (!s) return
    if (s.isSymbolicLink()) throw new Error(`${path.relative(root, at)} is a link, so DevFlow doesn’t write there. Nothing was changed.`)
  }
}

export function readProject(root) {
  for (const dir of [DOCS, ...HOMES]) noLinks(root, dir)
  // One that is a link counts as not there: it isn't written through.
  const text = rel => (stat(path.join(root, rel))?.isFile() ? readFileSync(path.join(root, rel), 'utf8') : null)
  const copies = {}, pointers = {}
  const walk = (dir, rel, out) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name), at = rel ? `${rel}/${e.name}` : e.name
      if (e.name === '__pycache__' || e.name === '.DS_Store') continue
      if (e.isDirectory()) walk(file, at, out)
      // A link in place of a file is an edit too: it gets an id no file of a skill has.
      else out[at] = e.isFile() ? blobSha(readFileSync(file)) : '0'.repeat(40)
    }
  }
  const folders = dir => (stat(path.join(root, dir))?.isDirectory() ? readdirSync(path.join(root, dir), { withFileTypes: true }) : [])
  for (const e of folders(DOCS)) if (e.isDirectory()) walk(path.join(root, DOCS, e.name), '', (copies[e.name] = {}))
  for (const home of HOMES) {
    for (const e of folders(home)) {
      const rel = `${home}/${e.name}/SKILL.md`, file = path.join(root, rel)
      if (e.isSymbolicLink()) pointers[rel] = '0'.repeat(40)
      else if (e.isDirectory() && stat(file)) pointers[rel] = stat(file).isFile() ? blobSha(readFileSync(file)) : '0'.repeat(40)
    }
  }
  return { upstream: text(`${DOCS}/UPSTREAM.md`), index: text(`${DOCS}/index.md`), agents: text(AGENTS), copies, pointers }
}

/** The full path of a file DevFlow wants to write or delete. Throws for anything but a file of a skill. */
export function safePath(root, rel) {
  const parts = typeof rel === 'string' ? rel.split('/') : []
  const plain = parts.length && !/[\\\0:]/.test(rel) && parts.every(p => p && p !== '.' && p !== '..' && p.toLowerCase() !== '.git')
  const allowed = rel === AGENTS || [DOCS, ...HOMES].some(dir => String(rel).startsWith(`${dir}/`))
  if (!plain || !allowed) throw new Error(`DevFlow doesn’t write to ${rel}. Nothing was changed.`)
  noLinks(root, rel)
  return path.join(root, ...parts)
}

/** Writes and deletes the files of a change. All of it is checked, and written beside its place, before anything is replaced. */
export function applyChange(root, writes, deletes) {
  const files = writes.map(w => ({ ...w, file: safePath(root, w.path) })), gone = deletes.map(rel => safePath(root, rel))
  for (const { file, path: rel } of files) if (stat(file) && !stat(file).isFile()) throw new Error(`${rel} isn’t a file here. Nothing was changed.`)
  const tag = `.devflow-${randomUUID().slice(0, 8)}`
  try {
    for (const { file, data, mode } of files) {
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file + tag, data, { flag: 'wx' })
      if (process.platform !== 'win32') chmodSync(file + tag, mode === '100755' ? 0o755 : stat(file) && !mode ? stat(file).mode & 0o777 : 0o644)
    }
    for (const { file } of files) renameSync(file + tag, file)
  } finally {
    for (const { file } of files) rmSync(file + tag, { force: true })
  }
  for (const file of gone) {
    rmSync(file, { force: true })
    // Folders it leaves empty go too, up to the one that holds the skills.
    for (let dir = path.dirname(file); ![DOCS, ...HOMES].some(d => path.join(root, d) === dir) && dir.startsWith(root + path.sep); dir = path.dirname(dir)) {
      try { rmdirSync(dir) } catch { break }
    }
  }
}

const textOf = result => result?.content?.[0]?.text ?? ''
const say = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) })

/** Runs a skill_project call. `call(name, args)` asks DevFlow and gives the tool's result; failures it throws. */
export async function projectSkills(args, call, cwd = process.cwd()) {
  const { project: _p, remote: _r, ...asked } = args && typeof args === 'object' ? args : {}
  const root = projectRoot(typeof asked.path === 'string' && asked.path ? asked.path : cwd)
  const result = await call('skill_project', { ...asked, project: readProject(root), remote: remoteOf(root) })
  if (result.isError) return result
  let plan
  try { plan = JSON.parse(textOf(result)) } catch { return result }
  if (!Array.isArray(plan?.writes) || !Array.isArray(plan?.deletes)) return result
  for (const w of [...plan.writes.map(w => w.path), ...plan.deletes]) safePath(root, w) // before anything is downloaded
  const writes = []
  for (const w of plan.writes) {
    if (typeof w.text === 'string') { writes.push({ path: w.path, data: Buffer.from(w.text, 'utf8') }); continue }
    let base64 = '', offset = 0
    do {
      const r = await call('skill_files', { repo: w.from.repo, sha: w.from.sha, offset })
      if (r.isError) throw new Error(`${textOf(r)} Nothing was changed.`)
      const part = JSON.parse(textOf(r))
      base64 += part.data
      offset = part.next ?? 0
      if (base64.length > MAX_FILE * 1.4) throw new Error(`${w.path} is too large. Nothing was changed.`)
    } while (offset)
    const data = Buffer.from(base64, 'base64')
    if (blobSha(data) !== w.from.sha) throw new Error(`${w.path} didn’t arrive whole. Nothing was changed; try again.`)
    writes.push({ path: w.path, data, mode: w.mode })
  }
  applyChange(root, writes, plan.deletes)
  const changed = writes.length + plan.deletes.length
  return say(JSON.stringify({ project: root, ...plan.answer, ...(changed ? { written: plan.writes.map(w => w.path), ...(plan.deletes.length ? { deleted: plan.deletes } : {}), next: 'Nothing is committed. Show the person git status.' } : {}) }))
}
