import { db } from '../database/db'
import { ActionError } from '../actions/registry'
import { type GitHub } from '../github/client'
import { parseRepo, splitRepo, type FileWrite } from '../github/types'
import { gitBlobSha } from '../sync/paths'
import { AGENTS, DOCS, HOMES, INDEX, pointer, pointerPaths, put, readHead, readUpstream, take, UPSTREAM, type Change, type ProjectState, type Source } from './layout'
import { blobText, filesAt, findSkill, type Found, type Library } from './library'

/** The copies of skills in a project: how each stands against its repo, and what an add, an update or a removal does to it. */

export type CopyState = 'current' | 'behind' | 'edited' | 'gone'
export interface Copy {
  skill: string
  /** owner/repo, or what UPSTREAM.md says when that is no GitHub repo. */
  repo: string
  commit: string
  copied: string
  state: CopyState
  /** The files that aren't as they were copied. */
  edited: string[]
  /** For `gone`: why. */
  reason?: string
}

/** The files of a copy that differ from the commit it came from; null when that commit can't be found. */
async function editsOf(gh: GitHub, library: Library, state: ProjectState, skill: string, commit: string): Promise<{ edited: string[]; files: Record<string, string> } | null> {
  const source = await filesAt(gh, library, skill, commit)
  if (!source) return null
  const files = Object.fromEntries(source.map(f => [f.path, f.sha])), have = state.copies[skill] ?? {}
  const edited = [...new Set([...Object.keys(files), ...Object.keys(have)])].filter(p => files[p] !== have[p]).sort().map(p => `${DOCS}/${skill}/${p}`)
  // A pointer that is missing is only written again; one with other words in it is somebody's change.
  const there = pointerPaths(skill).filter(p => p in state.pointers), md = files['SKILL.md']
  if (there.length && md) {
    const head = readHead(await blobText(gh, library.repo, md)), want = head && await gitBlobSha(pointer(skill, head))
    edited.push(...there.filter(p => state.pointers[p] !== want))
  }
  return { edited, files }
}

export async function copiesIn(gh: GitHub, state: ProjectState, libraries: Library[]): Promise<Copy[]> {
  return Promise.all(Object.entries(readUpstream(state.upstream)).map(async ([skill, row]): Promise<Copy> => {
    const repo = parseRepo(row.from) ?? row.from, copy = { skill, repo, commit: row.commit, copied: row.copied, edited: [] }
    const library = libraries.find(l => l.repo.toLowerCase() === repo.toLowerCase())
    if (!library) return { ...copy, state: 'gone', reason: `${repo} isn’t connected, or can’t be read.` }
    const now = library.skills.find(s => s.name === skill)
    if (!now) return { ...copy, state: 'gone', reason: `${repo} no longer has this skill.` }
    const edits = await editsOf(gh, library, state, skill, row.commit)
    if (!edits) return { ...copy, state: 'gone', reason: `${repo} no longer has the commit it was copied from.` }
    if (edits.edited.length) return { ...copy, state: 'edited', edited: edits.edited }
    const same = now.files.length === Object.keys(edits.files).length && now.files.every(f => edits.files[f.path] === f.sha)
    return { ...copy, state: same ? 'current' : 'behind' }
  }))
}

export type CopyChange = 'add' | 'update' | 'remove'
export interface Planned { change: Change; done: { skill: string; from?: string; to?: string }[]; skipped: { skill: string; reason: string }[] }

const sourceOf = (f: Found): Source => ({ name: f.skill.name, repo: f.library.repo, commit: f.commit, head: f.skill.head, files: f.skill.files })

/** What adding these skills (by address) to the project comes to. Refuses rather than write over anything. */
export async function planAdd(gh: GitHub, state: ProjectState, found: Found[], today: string): Promise<Planned> {
  const rows = readUpstream(state.upstream)
  for (const { skill: { name }, library } of found) {
    const from = rows[name] && (parseRepo(rows[name].from) ?? rows[name].from)
    if (from) throw new ActionError(from.toLowerCase() === library.repo.toLowerCase() ? `${name} is already in this project. Update it instead.` : `This project already has a skill called ${name}, from ${from}.`, 'conflict')
    if (Object.keys(state.copies[name] ?? {}).length || pointerPaths(name).some(p => p in state.pointers)) throw new ActionError(`This project already has a skill called ${name} of its own.`, 'conflict')
  }
  return { change: put(state, found.map(sourceOf), today), done: found.map(f => ({ skill: f.skill.name, to: f.commit })), skipped: [] }
}

/** An edited copy stays as it is, and is said; so does one with nothing new. */
export async function planUpdate(gh: GitHub, state: ProjectState, names: string[], today: string, libraries: Library[], pins: Record<string, string> = {}): Promise<Planned> {
  const rows = readUpstream(state.upstream), copies = await copiesIn(gh, state, libraries)
  const missing = names.filter(n => !rows[n])
  if (missing.length) throw new ActionError(`${missing.join(', ')} ${missing.length === 1 ? 'isn’t a copied skill' : 'aren’t copied skills'} in this project.`, 'not_found')
  const skipped: Planned['skipped'] = [], found: Found[] = []
  for (const copy of copies.filter(c => !names.length || names.includes(c.skill))) {
    if (copy.state === 'behind') found.push(await findSkill(`${copy.repo}:${copy.skill}${pins[copy.skill] ? `@${pins[copy.skill]}` : ''}`, gh))
    else skipped.push({
      skill: copy.skill, reason: copy.state === 'current' ? 'It is up to date.' : copy.state === 'gone' ? copy.reason!
        : `It was edited in this project, so it isn’t overwritten: ${copy.edited.join(', ')}. Make the change in ${copy.repo} and undo it here, then update.`,
    })
  }
  return { change: found.length ? put(state, found.map(sourceOf), today) : { writes: [], deletes: [] }, done: found.map(f => ({ skill: f.skill.name, from: rows[f.skill.name].commit, to: f.commit })), skipped }
}

export async function planRemove(gh: GitHub, state: ProjectState, names: string[], libraries: Library[]): Promise<Planned> {
  const copies = await copiesIn(gh, state, libraries)
  if (!names.length) throw new ActionError('Say which skills to remove.')
  for (const name of names) {
    const copy = copies.find(c => c.skill === name)
    if (!copy) throw new ActionError(`${name} isn’t a copied skill in this project.`, 'not_found')
    if (copy.state === 'edited') throw new ActionError(`${name} was edited in this project (${copy.edited.join(', ')}), and removing it would lose that. Undo the edit first.`, 'conflict')
  }
  return { change: take(state, names), done: names.map(skill => ({ skill, from: copies.find(c => c.skill === skill)!.commit })), skipped: [] }
}

/* ── A project's repo on GitHub ── */

export interface RepoCopies { commit: string | null; state: ProjectState }
const NONE: ProjectState = { upstream: null, index: null, agents: null, copies: {}, pointers: {} }
const cacheKey = (repo: string) => `skills:copies:${repo.toLowerCase()}`

/** What a repo's branch has of skills. Read again only when the branch has moved. */
export async function repoCopies(gh: GitHub, repo: string, branch?: string): Promise<RepoCopies> {
  const ref = splitRepo(repo), on = branch ?? (await gh.getRepo(ref))?.defaultBranch
  if (!on) throw new ActionError(`GitHub can’t find ${repo}, or your account can’t see it.`, 'not_found')
  const head = await gh.getHead(ref, on)
  if (!head) return { commit: null, state: NONE }
  const known = (await db.kv.get(cacheKey(repo)))?.value as RepoCopies | undefined
  if (known?.commit === head.commitSha) return known
  const tree = await gh.getTree(ref, head.treeSha), state: ProjectState = { ...NONE, copies: {}, pointers: {} }
  const text = async (path: string) => { const e = tree.find(t => t.path === path); return e ? gh.getBlob(ref, e.sha) : null }
  for (const { path, sha } of tree) {
    const copy = path.startsWith(`${DOCS}/`) && /^([^/]+)\/(.+)$/.exec(path.slice(DOCS.length + 1))
    if (copy) (state.copies[copy[1]] ??= {})[copy[2]] = sha
    else if (HOMES.some(h => path.startsWith(`${h}/`)) && path.endsWith('/SKILL.md')) state.pointers[path] = sha
  }
  ;[state.upstream, state.index, state.agents] = await Promise.all([UPSTREAM, INDEX, AGENTS].map(text))
  const now = { commit: head.commitSha, state }
  await db.kv.put({ key: cacheKey(repo), value: now })
  return now
}

/** Base64 of a file of a skills repo as text where it is text, so that a commit shows it as such and no byte of it changes. */
export function asText(base64: string): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(atob(base64), c => c.charCodeAt(0)))
    return text.includes('\0') ? null : text
  } catch { return null }
}

/** The change as files of a commit. */
export async function filesOf(gh: GitHub, change: Change): Promise<FileWrite[]> {
  const writes = await Promise.all(change.writes.map(async (w): Promise<FileWrite> => {
    if ('text' in w) return { path: w.path, content: w.text }
    const data = await gh.getBlob(splitRepo(w.from.repo), w.from.sha, true), text = asText(data)
    return text === null ? { path: w.path, content: data, binary: true, mode: w.mode } : { path: w.path, content: text, mode: w.mode }
  }))
  return [...writes, ...change.deletes.map(path => ({ path, content: null }))]
}
