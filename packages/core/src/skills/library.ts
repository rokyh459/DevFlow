import { db } from '../database/db'
import { type GitHub } from '../github/client'
import { github } from '../github/token'
import { GitHubError, splitRepo, type TreeEntry } from '../github/types'
import type { RestGitCommit } from '../github/wire/code'
import { ActionError } from '../actions/registry'
import { readHead, SKILL_NAME, type SkillHead, type SourceFile } from './layout'
import { connectedRepos } from './prefs'

/** What is in a skills repo: every folder with a SKILL.md that says its name and what it is for. */

export interface Skill { name: string; description: string; /** Its folder in the repo; '' for a repo that is one skill. */ dir: string; head: SkillHead; files: SourceFile[] }
export interface Library {
  repo: string
  branch: string
  /** Missing in one kept by an older version. */
  defaultBranch?: string
  /** null: the repo is empty. */
  commit: string | null
  canPush: boolean
  private: boolean
  skills: Skill[]
  /** Folders with a SKILL.md that can't be used, and why. */
  problems: { path: string; reason: string }[]
}

const SKIP = /(?:^|\/)(?:node_modules|__pycache__|\.git)\//
/** Where agents look for skills. In a skills repo they are most often links or pointers to the real ones. */
const HOME = /(?:^|\/)\.(?:claude|agents|codex|cursor)\/skills\//
const LINK = '120000'
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const inside = (path: string, dir: string) => !dir || path.startsWith(`${dir}/`)

/** The folders that are skills, each with its files. One inside another belongs to the outer one. */
export function skillFolders(tree: TreeEntry[]): { dir: string; files: SourceFile[]; md: string }[] {
  const files = tree.filter(e => e.mode !== LINK && !SKIP.test(e.path))
  let mds = files.filter(e => e.path === 'SKILL.md' || e.path.endsWith('/SKILL.md'))
  if (mds.some(e => !HOME.test(e.path))) mds = mds.filter(e => !HOME.test(e.path))
  const dirs: string[] = []
  for (const dir of mds.map(e => folderOf(e.path)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))) {
    // A SKILL.md at the top makes the repo itself the skill, unless there are others: then it is only about them.
    if (dir ? !dirs.some(d => inside(dir, d)) : mds.length === 1) dirs.push(dir)
  }
  return dirs.sort().map(dir => {
    const own = files.filter(e => inside(e.path, dir)).map(({ path, ...e }) => ({ path: dir ? path.slice(dir.length + 1) : path, ...e }))
    return { dir, files: own, md: own.find(f => f.path === 'SKILL.md')!.sha }
  })
}

/** Runs over a list a few at a time, so a big repo isn't hundreds of requests at once. */
export async function eachOf<T, R>(list: T[], run: (item: T) => Promise<R>, at = 8): Promise<R[]> {
  const out = Array<R>(list.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(at, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await run(list[i]) } }))
  return out
}

const treeAt = async (gh: GitHub, repo: string, commit: string) => {
  const ref = splitRepo(repo), c = await gh.call<RestGitCommit>('GET', `/repos/${repo}/git/commits/${commit}`)
  return gh.getTree(ref, c!.tree.sha)
}

async function readSkills(gh: GitHub, repo: string, commit: string): Promise<Pick<Library, 'skills' | 'problems'>> {
  const skills: Skill[] = [], problems: Library['problems'] = []
  const read = await eachOf(skillFolders(await treeAt(gh, repo, commit)), async f => ({ ...f, head: readHead(await gh.getBlob(splitRepo(repo), f.md)) }))
  for (const { dir, files, head } of read) {
    const no = (reason: string) => problems.push({ path: dir ? `${dir}/SKILL.md` : 'SKILL.md', reason })
    if (!head) no('It doesn’t start with a name and a description between --- lines.')
    else if (!SKILL_NAME.test(head.name)) no(head.name ? `“${head.name}” can’t be the name of a folder.` : 'It has no name.')
    else if (!head.description || !head.block) no('It has no description.')
    else if (skills.some(s => s.name.toLowerCase() === head.name.toLowerCase())) no(`Another skill in this repo is called ${head.name} too.`)
    else skills.push({ name: head.name, description: head.description, dir, head, files })
  }
  return { skills: skills.sort((a, b) => a.name.localeCompare(b.name)), problems }
}

/* What a commit holds never changes: the latest is kept on this device, older ones while DevFlow runs. */
const cacheKey = (repo: string, branch: string | null) => `skills:library:${repo.toLowerCase()}@${branch ?? ''}`
const older = new Map<string, Promise<Pick<Library, 'skills' | 'problems'>>>()
const keep = <T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>) => {
  let found = map.get(key)
  if (!found) { found = make(); map.set(key, found); found.catch(() => map.delete(key)); if (map.size > 60) map.delete(map.keys().next().value!) }
  return found
}

export const cachedLibrary = async (repo: string, branch: string | null) => ((await db.kv.get(cacheKey(repo, branch)))?.value as Library | undefined) ?? null

/** A connected repo as it is now. What was read before is used while its branch hasn't moved. */
export async function loadLibrary(repo: string, branch: string | null, gh?: GitHub): Promise<Library> {
  const client = gh ?? await github(), info = await client.getRepo(splitRepo(repo))
  if (!info) throw new GitHubError(`GitHub can’t find ${repo}, or your account can’t see it.`, 404)
  const on = branch ?? info.defaultBranch, head = await client.getHead(splitRepo(repo), on)
  if (!head && branch) throw new GitHubError(`${repo} has no branch “${branch}”.`, 404)
  const about = { repo: info.fullName, branch: on, defaultBranch: info.defaultBranch, canPush: info.canPush, private: info.private }, known = await cachedLibrary(repo, branch)
  const library: Library = !head ? { ...about, commit: null, skills: [], problems: [] }
    : { ...about, commit: head.commitSha, ...(known?.commit === head.commitSha ? { skills: known.skills, problems: known.problems } : await readSkills(client, repo, head.commitSha)) }
  await db.kv.put({ key: cacheKey(repo, branch), value: library })
  return library
}

const connected = async (repo: string) => {
  const found = (await connectedRepos()).find(r => r.fullName.toLowerCase() === repo.toLowerCase())
  if (!found) throw new ActionError(`${repo} isn’t one of the connected skills repos. The person connects one on DevFlow’s Skills page.`, 'not_found')
  return found
}
export const libraryOf = async (repo: string, gh?: GitHub) => { const r = await connected(repo); return loadLibrary(r.fullName, r.branch, gh) }

/** Every connected repo; one that can't be read says why and doesn't stop the others. */
export async function loadLibraries(gh?: GitHub): Promise<{ libraries: Library[]; errors: { repo: string; error: string }[] }> {
  const libraries: Library[] = [], errors: { repo: string; error: string }[] = []
  await Promise.all((await connectedRepos()).map(r => loadLibrary(r.fullName, r.branch, gh).then(l => { libraries.push(l) }, e => { errors.push({ repo: r.fullName, error: (e as Error).message }) })))
  return { libraries: libraries.sort((a, b) => a.repo.localeCompare(b.repo)), errors }
}

/* ── A skill by its address: `name`, `owner/repo:name`, or with the commit it is wanted from, `owner/repo:name@<commit>` ── */

export interface Found { library: Library; skill: Skill; commit: string; address: string }
const ADDRESS = /^(?:([\w.-]+\/[\w.-]+):)?([\w.-]+)(?:@([0-9a-f]{40}))?$/

export async function findSkill(address: string, gh?: GitHub): Promise<Found> {
  const [, repo, name, commit] = ADDRESS.exec(address.trim()) ?? []
  if (!name) throw new ActionError(`“${address}” isn’t a skill. Use its name, or owner/repo:name.`)
  const all = repo ? { libraries: [await libraryOf(repo, gh)], errors: [] } : await loadLibraries(gh)
  const has = all.libraries.filter(l => l.skills.some(s => s.name === name))
  if (has.length > 1) throw new ActionError(`More than one repo has ${name}. Say which: ${has.map(l => `${l.repo}:${name}`).join(' or ')}.`, 'conflict')
  let library = has[0]
  if (!library && !commit) {
    const why = all.errors.length ? ` Not read: ${all.errors.map(e => `${e.repo} (${e.error})`).join('; ')}.` : ''
    if (!repo && !all.libraries.length && !why) throw new ActionError('No skills repo is connected. The person connects one on DevFlow’s Skills page.', 'not_found')
    throw new ActionError(`There is no skill ${name}${repo ? ` in ${repo}` : ' in the connected repos'}.${why}`, 'not_found')
  }
  library ??= all.libraries[0]
  const at = commit ?? library?.commit
  let skill = library?.skills.find(s => s.name === name)
  if (library && commit && commit !== library.commit) {
    const client = gh ?? await github(), from = library.repo
    skill = (await keep(older, `${from.toLowerCase()}@${commit}`, () => readSkills(client, from, commit))).skills.find(s => s.name === name)
  }
  if (!library || !at || !skill) throw new ActionError(`There is no skill ${name} at that commit.`, 'not_found')
  return { library, skill, commit: at, address: `${library.repo}:${name}@${at}` }
}

/* ── Older versions, for telling whether a copy was edited ── */

const trees = new Map<string, Promise<TreeEntry[]>>(), texts = new Map<string, Promise<string>>()
export const blobText = (gh: GitHub, repo: string, sha: string) => keep(texts, `${repo.toLowerCase()}:${sha}`, () => gh.getBlob(splitRepo(repo), sha))

/** A skill's files at a commit, found by the folder it has now or else by its name. Null when the commit or the skill isn't there. */
export async function filesAt(gh: GitHub, library: Library, name: string, commit: string): Promise<SourceFile[] | null> {
  const now = library.skills.find(s => s.name === name)
  if (now && library.commit === commit) return now.files
  let tree: TreeEntry[]
  try { tree = await keep(trees, `${library.repo.toLowerCase()}@${commit}`, () => treeAt(gh, library.repo, commit)) } catch (error) {
    if (error instanceof GitHubError && [404, 409, 422].includes(error.status)) return null
    throw error
  }
  const all = skillFolders(tree)
  return (all.find(f => now && f.dir === now.dir) ?? all.find(f => f.dir.split('/').pop() === name))?.files ?? null
}

