import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, before, after } from 'node:test'
import { handleLocal } from '../src/local/index.js'
import { githubOf, parseDiff, parseStatus, withoutSecret } from '../src/local/git.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-local-')))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' }
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' }).toString()
const ask = (op, more) => handleLocal({ op: `local.${op}`, ...more })
const make = name => { const at = path.join(top, name); mkdirSync(at, { recursive: true }); return at }
const repo = name => { const at = make(name); git(at, 'init', '-q', '-b', 'main'); return at }
const commit = (at, file, text, say) => { writeFileSync(path.join(at, file), text); git(at, 'add', '-A'); git(at, 'commit', '-qm', say) }

before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))

test('a folder is refused until it is linked, and again once it isn’t', async () => {
  const at = make('plain')
  await assert.rejects(ask('status', { folder: at }), /isn’t linked/)
  assert.deepEqual(await ask('link', { path: at }), { folder: at, git: false, github: null })
  assert.deepEqual(await ask('status', { folder: at }), { folder: at, git: null })
  await assert.rejects(ask('status', { folder: path.join(at, '..') }), /isn’t linked/)
  await assert.rejects(ask('diff', { folder: at }), /isn’t a git repo/)
  await ask('unlink', { folder: at })
  await assert.rejects(ask('status', { folder: at }), /isn’t linked/)
})

test('the home folder and the disk can’t be linked, nor a file or nothing', async () => {
  await assert.rejects(ask('link', { path: os.homedir() }), /own folder/)
  await assert.rejects(ask('link', { path: path.parse(top).root }), /own folder/)
  await assert.rejects(ask('link', { path: '' }), /Choose a folder/)
  await assert.rejects(ask('link', { path: path.join(top, 'nowhere') }), /There is no folder/)
})

test('a repo without GitHub, before its first commit and after', async () => {
  const at = repo('fresh')
  writeFileSync(path.join(at, 'a b.txt'), 'one\ntwo')
  await ask('link', { path: at })
  let { git: g } = await ask('status', { folder: at })
  assert.equal(g.branch, 'main'); assert.equal(g.head, null); assert.equal(g.hasRemote, false)
  assert.deepEqual(g.files, [{ path: 'a b.txt', status: 'new', staged: false }])
  let { files } = await ask('diff', { folder: at })
  assert.equal(files[0].patch, '@@ -0,0 +1,2 @@\n+one\n+two\n\\ No newline at end of file')
  git(at, 'add', '-A')
  ;({ files } = await ask('diff', { folder: at }))
  assert.equal(files[0].status, 'added')
  git(at, 'commit', '-qm', 'first')
  ;({ git: g } = await ask('status', { folder: at }))
  assert.deepEqual(g.files, [])
  // No remote: there is nowhere to push to, so nothing waits to be pushed.
  assert.deepEqual(g.unpushed, [])
})

test('changes, renames, deletions, pictures and links', async () => {
  const at = repo('changes')
  const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n'
  writeFileSync(path.join(at, 'gone.txt'), 'x\n'); writeFileSync(path.join(at, 'old name.txt'), long); commit(at, 'kept.txt', 'a\nb\nc\n', 'first')
  writeFileSync(path.join(at, 'kept.txt'), 'a\ndiff --git is only text\nc\n')
  git(at, 'rm', '-q', 'gone.txt'); git(at, 'mv', 'old name.txt', 'nächster.txt')
  writeFileSync(path.join(at, 'dot.png'), Buffer.from([1, 0, 2]))
  writeFileSync(path.join(top, 'secret'), 'not in the repo'); symlinkSync(path.join(top, 'secret'), path.join(at, 'out'))
  await ask('link', { path: at })
  const { git: g } = await ask('status', { folder: at })
  assert.deepEqual(Object.fromEntries(g.files.map(f => [f.path, f.status])), { 'kept.txt': 'modified', 'gone.txt': 'removed', 'nächster.txt': 'renamed', 'dot.png': 'new', out: 'new' })
  assert.equal(g.files.find(f => f.status === 'renamed').previous, 'old name.txt')
  const { files, more } = await ask('diff', { folder: at }), by = Object.fromEntries(files.map(f => [f.filename, f]))
  assert.equal(more, 0)
  assert.match(by['kept.txt'].patch, /^@@ [\s\S]*-b\n\+diff --git is only text/)
  assert.equal(by['gone.txt'].status, 'removed')
  assert.equal(by['nächster.txt'].previous, 'old name.txt')
  assert.equal(by['dot.png'].patch, null)
  assert.ok(!by.out.patch.includes('not in the repo'))
})

test('what isn’t pushed, also on a branch that never was', async () => {
  const server = make('server.git'); git(server, 'init', '-q', '--bare', '-b', 'main')
  const at = repo('pushed')
  commit(at, 'a', '1', 'first'); git(at, 'remote', 'add', 'origin', server); git(at, 'push', '-qu', 'origin', 'main')
  commit(at, 'a', '2', 'second')
  await ask('link', { path: at })
  let { git: g } = await ask('status', { folder: at })
  assert.equal(g.ahead, 1); assert.deepEqual(g.unpushed.map(c => c.subject), ['second'])
  await ask('branch', { folder: at, name: 'df-1-x' }); commit(at, 'a', '3', 'third')
  ;({ git: g } = await ask('status', { folder: at }))
  assert.equal(g.branch, 'df-1-x'); assert.equal(g.upstream, null)
  assert.deepEqual(g.unpushed.map(c => c.subject), ['third', 'second'])
})

test('goes to a branch that is there, also one only on the remote, and never over changes', async () => {
  const from = repo('origin-repo'); commit(from, 'a', '1', 'first'); git(from, 'switch', '-qc', 'far/away'); commit(from, 'a', 'far', 'far'); git(from, 'switch', '-q', 'main')
  const at = path.join(top, 'cloned'); git(top, 'clone', '-q', from, at); git(at, 'branch', 'near')
  await ask('link', { path: at })
  const { branches } = await ask('branches', { folder: at })
  assert.deepEqual(branches.map(b => [b.name, b.remote]).sort(), [['far/away', 'origin/far/away'], ['main', null], ['near', null]])
  // Changes come along, when that branch has the same file.
  writeFileSync(path.join(at, 'a'), 'mine')
  assert.deepEqual(await ask('switch', { folder: at, name: 'near' }), { branch: 'near' })
  await assert.rejects(ask('switch', { folder: at, name: 'far/away' }), /far\/away has another version of a\. Commit or stash/)
  assert.equal(readFileSync(path.join(at, 'a'), 'utf8'), 'mine')
  assert.deepEqual((await ask('branches', { folder: at })).branches.map(b => b.name).includes('far/away'), true)
  git(at, 'checkout', '-q', '--', 'a')
  await ask('switch', { folder: at, name: 'far/away' })
  assert.equal((await ask('status', { folder: at })).git.upstream, 'origin/far/away')
  // One another worktree has, one that isn't there, and what is no name.
  const tree = await ask('worktree', { folder: at, name: 'main' })
  assert.equal((await ask('branches', { folder: at })).branches.find(b => b.name === 'main').at, tree.path)
  await assert.rejects(ask('switch', { folder: at, name: 'main' }), /is open in/)
  await assert.rejects(ask('switch', { folder: at, name: 'nope' }), /no branch nope/)
  await assert.rejects(ask('switch', { folder: at, name: '--orphan' }), /can’t be a branch name/)
})

test('a branch and a worktree are made once, then found; nothing else gets in by the name', async () => {
  const at = repo('shop')
  commit(at, 'a', '1', 'first')
  await ask('link', { path: at })
  writeFileSync(path.join(at, 'a'), 'not committed')
  assert.deepEqual(await ask('branch', { folder: at, name: 'df-1-login' }), { branch: 'df-1-login', made: true })
  assert.equal(readFileSync(path.join(at, 'a'), 'utf8'), 'not committed')
  assert.equal((await ask('branch', { folder: at, name: 'main' })).made, false)
  const made = await ask('worktree', { folder: at, name: 'feat/df-2' })
  assert.deepEqual(made, { path: path.join(top, 'shop.worktrees', 'feat-df-2'), branch: 'feat/df-2', made: true })
  assert.equal((await ask('worktree', { folder: at, name: 'feat/df-2' })).made, false)
  const { git: g } = await ask('status', { folder: at })
  assert.deepEqual(g.worktrees.map(w => [w.branch, w.main]), [['main', true], ['feat/df-2', false]])
  assert.deepEqual(await ask('diff', { folder: at, at: made.path }), { files: [], more: 0 })
  await assert.rejects(ask('diff', { folder: at, at: top }), /isn’t a worktree/)
  for (const name of ['--orphan', 'a b', '../x', '', null]) await assert.rejects(ask('branch', { folder: at, name }), /can’t be a branch name/)
})

test('only programs it knows are opened, and unknown requests say so', async () => {
  const at = make('open'); await ask('link', { path: at })
  await assert.rejects(ask('open', { folder: at, kind: 'editor', app: '/bin/sh' }), /no code editor/)
  await assert.rejects(ask('open', { folder: at, kind: 'shell' }), /editor or a terminal/)
  await assert.rejects(ask('constructor', {}), /older than DevFlow/)
})

test('folders to choose from: no hidden ones, repos marked', async () => {
  const at = make('pick'); make('pick/.hidden'); make('pick/b2'); make('pick/b10'); git(make('pick/a'), 'init', '-q'); writeFileSync(path.join(at, 'file'), '')
  const r = await ask('browse', { path: at })
  assert.deepEqual(r.folders.map(f => [f.name, f.git]), [['a', true], ['b2', false], ['b10', false]])
  assert.equal(r.parent, top)
})

test('addresses and git’s own answers', () => {
  assert.equal(githubOf('git@github.com:a/b.git'), 'a/b'); assert.equal(githubOf('https://github.com/a/b.c/'), 'a/b.c'); assert.equal(githubOf('https://gitlab.com/a/b'), null)
  assert.equal(withoutSecret('https://me:ghp_x@github.com/a/b'), 'https://github.com/a/b')
  assert.equal(parseStatus('# branch.oid abc\0# branch.head (detached)\0').branch, null)
  assert.equal(parseStatus('u UU N... 1 1 1 1 a b c my file\0').files[0].path, 'my file')
  assert.deepEqual(parseDiff('', ''), [])
})
