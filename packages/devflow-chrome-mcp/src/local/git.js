import { execFile } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import path from 'node:path'

/**
 * What git knows of a linked folder: read with the person's own git, and changed in three ways only: going to a branch, a new
 * branch and a new worktree. Nothing here commits, pushes, or throws work away.
 */

const MAX_FILES = 500
const MAX_DIFF = 200
/** A file's changes over this are not sent: nobody reads them, and Chrome would have to carry them. */
const MAX_PATCH = 200_000
const MAX_TOTAL = 4_000_000

/** `--no-optional-locks`: only looking never gets in the way of the person's own git. */
export function git(cwd, args, { timeout = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['--no-optional-locks', '-c', 'core.quotePath=false', '-c', 'color.ui=false', ...args],
      { cwd, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        if (error.code === 'ENOENT') return reject(Object.assign(new Error('Git isn’t installed on this computer.'), { code: 'no-git' }))
        if (error.killed) return reject(new Error('Git took too long to answer.'))
        reject(new Error(stderr.trim().replace(/^(fatal|error): /, '') || error.message))
      })
    child.stdin?.end()
  })
}
const maybe = (cwd, args) => git(cwd, args).then(s => s.trim() || null, () => null)

/** The root of the working tree a folder is in, or null when git doesn't know the folder. */
export async function rootOf(folder) {
  const top = await git(folder, ['rev-parse', '--show-toplevel']).catch(e => { if (e.code === 'no-git') throw e; return '' })
  return top.trim() ? realpathSync(top.trim()) : null
}

/** owner/name when origin is on GitHub. */
export const githubOf = url => /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url ?? '')?.[1] ?? null
/** An address can carry a token: https://name:token@host/… */
export const withoutSecret = url => (url ? url.replace(/^(\w+:\/\/)[^/@]*@/, '$1') : null)

const STATUS = { A: 'added', D: 'removed', R: 'renamed', C: 'copied' }

/** `git status --porcelain=v2 --branch -z`, taken apart. */
export function parseStatus(text) {
  const out = { branch: null, head: null, upstream: null, ahead: 0, behind: 0, files: [] }
  const parts = text.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.startsWith('# branch.head ')) out.branch = p.slice(14) === '(detached)' ? null : p.slice(14)
    else if (p.startsWith('# branch.oid ')) out.head = p.slice(13) === '(initial)' ? null : p.slice(13)
    else if (p.startsWith('# branch.upstream ')) out.upstream = p.slice(18)
    else if (p.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(p); out.ahead = Number(m?.[1] ?? 0); out.behind = Number(m?.[2] ?? 0) }
    else if (p.startsWith('? ')) out.files.push({ path: p.slice(2), status: 'new', staged: false })
    else if (/^[12u] /.test(p)) {
      const fields = p.split(' '), kind = fields[0], xy = fields[1]
      // Everything before the path has a fixed number of fields; the path may have spaces of its own.
      const name = fields.slice(kind === '1' ? 8 : kind === '2' ? 9 : 10).join(' ')
      const letter = xy[0] !== '.' ? xy[0] : xy[1]
      out.files.push({ path: name, status: kind === 'u' ? 'conflict' : STATUS[letter] ?? 'modified', staged: kind !== 'u' && xy[0] !== '.', ...(kind === '2' ? { previous: parts[++i] } : {}) })
    }
  }
  return out
}

/** `git worktree list --porcelain -z`. The first is the main one. */
export function parseWorktrees(text) {
  return text.split('\0\0').filter(b => b.trim()).map((block, i) => {
    const get = key => block.split('\0').find(l => l === key || l.startsWith(`${key} `))?.slice(key.length + 1)
    return { path: get('worktree'), branch: get('branch')?.replace(/^refs\/heads\//, '') ?? null, head: get('HEAD') ?? null, main: i === 0, gone: get('prunable') !== undefined, bare: get('bare') !== undefined }
  }).filter(w => w.path && !w.bare)
}

/** Everything the page shows of a folder. `git: null` for one git doesn't know. */
export async function status(folder) {
  const root = await rootOf(folder)
  if (!root) return { folder, git: null }
  const [state, url, trees, main] = await Promise.all([
    git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']).then(parseStatus),
    maybe(root, ['remote', 'get-url', 'origin']), worktrees(root),
    maybe(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']),
  ])
  const remotes = await maybe(root, ['remote'])
  // Not pushed: on no remote at all, which also counts for a branch that was never pushed. Without a remote there is nothing to push to.
  const log = state.head && remotes ? await git(root, ['log', 'HEAD', '--not', '--remotes', '--max-count=101', '--format=%H%x1f%s%x1f%an%x1f%aI%x1e']) : ''
  const commits = log.split('\x1e').map(l => l.trim()).filter(Boolean).map(l => { const [sha, subject, author, at] = l.split('\x1f'); return { sha, subject, author, at } })
  return {
    folder,
    git: {
      root, branch: state.branch, head: state.head, upstream: state.upstream, ahead: state.ahead, behind: state.behind,
      remote: withoutSecret(url), github: githubOf(url), hasRemote: !!remotes, defaultBranch: main?.replace(/^origin\//, '') ?? null,
      files: state.files.slice(0, MAX_FILES), moreFiles: Math.max(0, state.files.length - MAX_FILES),
      unpushed: commits.slice(0, 100), moreUnpushed: commits.length > 100, worktrees: trees,
    },
  }
}
export const worktrees = root => git(root, ['worktree', 'list', '--porcelain', '-z']).then(parseWorktrees, () => [])

/** A new file as a patch: git has none for a file it doesn't follow yet. */
export function newFilePatch(data) {
  if (data.includes(0)) return { patch: null, additions: 0 }
  const lines = data.toString('utf8').split('\n')
  const ends = lines.at(-1) === ''
  if (ends) lines.pop()
  if (!lines.length) return { patch: null, additions: 0 }
  return { patch: `@@ -0,0 +1,${lines.length} @@\n${lines.map(l => `+${l}`).join('\n')}${ends ? '' : '\n\\ No newline at end of file'}`, additions: lines.length }
}

/** `git diff --numstat -z` with `git diff` beside it: both list the same files in the same order. */
export function parseDiff(numstat, patches) {
  const parts = numstat.split('\0'), files = []
  for (let i = 0; i < parts.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(parts[i])
    if (!m) continue
    const renamed = m[3] === ''
    files.push({ previous: renamed ? parts[i + 1] : null, filename: renamed ? parts[i + 2] : m[3], additions: Number(m[1]) || 0, deletions: Number(m[2]) || 0 })
    if (renamed) i += 2
  }
  // A line of a file always starts with a space, + or -, so this can only be a header.
  const blocks = patches.split(/^(?=diff --git )/m).filter(b => b.startsWith('diff --git '))
  return files.map((f, i) => {
    const block = blocks[i] ?? '', at = block.search(/^@@ /m)
    const head = at < 0 ? block : block.slice(0, at)
    return { ...f, status: /^new file mode/m.test(head) ? 'added' : /^deleted file mode/m.test(head) ? 'removed' : f.previous ? 'renamed' : 'modified', patch: at < 0 ? null : block.slice(at).replace(/\n$/, '') }
  })
}

/** What isn't committed yet, staged or not, new files too, as the page's diff view takes it. */
export async function diff(folder) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  const base = await maybe(root, ['rev-parse', '--verify', 'HEAD']) ?? (await git(root, ['hash-object', '-t', 'tree', '--stdin'])).trim()
  const how = ['diff', base, '-M', '--no-ext-diff', '--no-textconv']
  const [numstat, patches, fresh] = await Promise.all([git(root, [...how, '--numstat', '-z']), git(root, how), git(root, ['ls-files', '--others', '--exclude-standard', '-z'])])
  const files = parseDiff(numstat, patches)
  const names = fresh.split('\0').filter(Boolean)
  const total = files.length + names.length
  for (const name of names.slice(0, Math.max(0, MAX_DIFF - files.length))) {
    const at = path.join(root, name)
    let made = { patch: null, additions: 0 }
    try {
      const s = lstatSync(at)
      // A link is its target's name, as git keeps it: what it leads to may be outside the folder.
      if (s.isSymbolicLink()) made = newFilePatch(Buffer.from(readlinkSync(at)))
      else if (s.isFile() && s.size <= MAX_PATCH) made = newFilePatch(readFileSync(at))
    } catch { continue } // gone since
    files.push({ filename: name, previous: null, status: 'added', deletions: 0, ...made })
  }
  let sent = 0
  return {
    files: files.slice(0, MAX_DIFF).map(f => {
      const fits = f.patch && f.patch.length <= MAX_PATCH && sent + f.patch.length <= MAX_TOTAL
      if (fits) sent += f.patch.length
      return { ...f, patch: fits ? f.patch : null }
    }),
    more: Math.max(0, total - MAX_DIFF),
  }
}

async function checkName(root, name) {
  if (typeof name !== 'string' || name.startsWith('-') || !await maybe(root, ['check-ref-format', '--branch', name])) throw new Error(`“${name}” can’t be a branch name.`)
  return { exists: await maybe(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]) !== null }
}

/** Makes a branch and goes to it, or only goes to it when it is there. Changes that aren't committed come along; git refuses when they can't. */
export async function branch(folder, name) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  const { exists } = await checkName(root, name)
  await git(root, exists ? ['switch', name] : ['switch', '-c', name], { timeout: 60_000 })
  return { branch: name, made: !exists }
}

const MAX_BRANCHES = 500
/**
 * The branches to go to, the one worked on last first. `remote`: only there yet, as origin/name; going to it makes it here.
 * `at`: another worktree has it, and git lets only one have a branch. As far as this computer knows: nothing is fetched.
 */
export async function branches(folder) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  const [text, trees] = await Promise.all([git(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%1f%(refname:lstrip=2)%1f%(refname:lstrip=3)%1f%(committerdate:iso-strict)%1f%(symref)', 'refs/heads', 'refs/remotes']), worktrees(root)])
  const all = text.split('\n').filter(Boolean).map(l => { const [ref, short, bare, date, link] = l.split('\x1f'); return { ref, short, bare, date, link } }).filter(b => !b.link)
  const here = all.filter(b => b.ref.startsWith('refs/heads/')).map(b => ({ name: b.short, date: b.date, remote: null, at: trees.find(w => w.branch === b.short && !w.gone && w.path !== root)?.path ?? null }))
  const had = new Set(here.map(b => b.name)), away = []
  for (const b of all) if (b.ref.startsWith('refs/remotes/') && !had.has(b.bare)) { had.add(b.bare); away.push({ name: b.bare, date: b.date, remote: b.short, at: null }) }
  return { branches: [...here, ...away].slice(0, MAX_BRANCHES), more: Math.max(0, here.length + away.length - MAX_BRANCHES) }
}

/** Goes to a branch that is there. Changes that aren't committed come along; when they would be written over, nothing happens. */
export async function switchTo(folder, name) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  await checkName(root, name)
  const { branches: list } = await branches(folder), it = list.find(b => b.name === name)
  if (!it) throw new Error(`There is no branch ${name} any more.`)
  if (it.at) throw new Error(`${name} is open in ${it.at}.`)
  try { await git(root, it.remote ? ['switch', '--track', '-c', name, it.remote] : ['switch', '--no-guess', name], { timeout: 60_000 }) } catch (e) {
    const files = /would be overwritten by checkout:\n([\s\S]*?)\n(?:Please|Aborting)/.exec(e.message)?.[1].split('\n').map(f => f.trim()).filter(Boolean)
    if (!files?.length) throw e
    throw new Error(`${name} has another version of ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}. Commit or stash your changes first.`)
  }
  return { branch: name }
}

/** A second folder for a branch, beside the first: shop → shop.worktrees/df-12-login. */
export async function worktree(folder, name) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  const { exists } = await checkName(root, name)
  const list = await worktrees(root), there = list.find(w => w.branch === name && !w.gone)
  if (there) return { path: there.path, branch: name, made: false }
  if (!await maybe(root, ['rev-parse', '--verify', 'HEAD'])) throw new Error('A worktree needs a first commit in the repo.')
  const main = list[0]?.path ?? root
  const at = path.join(path.dirname(main), `${path.basename(main)}.worktrees`, name.replace(/[^\w.-]+/g, '-'))
  if (existsSync(at)) throw new Error(`${at} is there already. Rename or remove it first.`)
  await git(root, ['worktree', 'add', ...(exists ? [at, name] : ['-b', name, at])], { timeout: 120_000 })
  return { path: realpathSync(at), branch: name, made: true }
}
