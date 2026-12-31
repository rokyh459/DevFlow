import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Approval } from '@devflow/core/database/db'
import { beforeEach, describe, expect, it } from 'vitest'
import { client, ctx, db, execute, newDevice, project } from '../../../tests/support/helpers'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { decideApproval, runRepoAction } from '@devflow/core/actions/repoActions'
import '@devflow/core/actions/skillsRepo'
import { newSkillText } from '@devflow/core/actions/skillsRepo'
import { copiesIn, repoCopies } from '@devflow/core/skills/copies'
import { pointer, put, readHead, readUpstream, take, useWhen, type ProjectState } from '@devflow/core/skills/layout'
import { findSkill, loadLibraries, loadLibrary, skillFolders } from '@devflow/core/skills/library'
import { connectedRepos, readSkillsPrefs } from '@devflow/core/skills/prefs'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { projectSkills } from '../../devflow-chrome-mcp/src/projectSkills.js'

const md = (name: string, description = `Does ${name}. Use when ${name} is wanted.`, body = `# ${name}\n`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}`
const MINE = 'octo/skills', THEIRS = 'team/skills', APP = 'octo/app'
const agent = { name: 'Claude Code', session: 's1' }
const EMPTY: ProjectState = { upstream: null, index: null, agents: null, copies: {}, pointers: {} }

beforeEach(async () => {
  ctx.gh.addRepo(MINE, { files: { 'README.md': '# Mine', 'skills/lint/SKILL.md': md('lint'), 'skills/lint/run.sh': '#!/bin/sh\n', 'skills/plan/SKILL.md': md('plan') } })
  ctx.gh.modes['skills/lint/run.sh'] = '100755'
  ctx.gh.addRepo(THEIRS, { canPush: false, files: { 'lint/SKILL.md': md('lint', 'Theirs: another one. Use when asked.'), 'deploy/SKILL.md': md('deploy') } })
  await execute('skills.connect', { repo: MINE })
})

describe('A skills repo', () => {
  const tree = (...paths: string[]) => paths.map(p => ({ path: p, sha: p, size: 1, mode: p.endsWith('.link') ? '120000' : '100644' }))
  const dirs = (...paths: string[]) => skillFolders(tree(...paths)).map(f => f.dir)
  it('has a skill in each folder with a SKILL.md, wherever it is', () => {
    expect(dirs('a/SKILL.md', 'x/y/b/SKILL.md', 'README.md')).toEqual(['a', 'x/y/b'])
    expect(dirs('a/SKILL.md', 'a/examples/b/SKILL.md'), 'one inside another').toEqual(['a'])
    expect(dirs('skills/a/SKILL.md', '.claude/skills/a/SKILL.md', 'node_modules/p/SKILL.md'), 'pointers and packages').toEqual(['skills/a'])
    expect(dirs('.claude/skills/a/SKILL.md'), 'a repo that keeps them there').toEqual(['.claude/skills/a'])
    expect(dirs('SKILL.md', 'ref/x.md'), 'the repo is one skill').toEqual([''])
    expect(dirs('SKILL.md', 'a/SKILL.md'), 'not when it has others').toEqual(['a'])
    expect(skillFolders(tree('a/SKILL.md', 'a/b.link', 'a/__pycache__/x.pyc'))[0].files.map(f => f.path)).toEqual(['SKILL.md'])
  })
  it('says which it can’t use', async () => {
    ctx.gh.push(MINE, { 'skills/bad/SKILL.md': '# No head', 'skills/none/SKILL.md': '---\nname: none\n---\n', 'zz/lint/SKILL.md': md('lint') })
    const l = await loadLibrary(MINE, null, client())
    expect(l.skills.map(s => s.name)).toEqual(['lint', 'plan'])
    expect(l.problems.map(p => p.path)).toEqual(['skills/bad/SKILL.md', 'skills/none/SKILL.md', 'zz/lint/SKILL.md'])
  })
  it('is read again only when it changed', async () => {
    await loadLibrary(MINE, null, client())
    ctx.gh.calls = []
    await loadLibrary(MINE, null, client())
    expect(ctx.gh.calls.some(c => c.includes('/git/blobs'))).toBe(false)
  })
  it('that can’t be read doesn’t stop the others', async () => {
    await execute('skills.connect', { repo: 'octo/gone' })
    const { libraries, errors } = await loadLibraries(client())
    expect([libraries.map(l => l.repo), errors.map(e => e.repo)]).toEqual([[MINE], ['octo/gone']])
  })
  it('is asked for by name when two have the same skill', async () => {
    await execute('skills.connect', { repo: THEIRS })
    await expect(findSkill('lint')).rejects.toThrow('More than one')
    expect((await findSkill(`${THEIRS}:lint`)).library.repo).toBe(THEIRS)
    expect((await findSkill('deploy')).library.repo).toBe(THEIRS)
    await execute('skills.disconnect', { repo: THEIRS })
    await expect(findSkill(`${THEIRS}:deploy`)).rejects.toThrow('isn’t one of the connected')
  })
  it('goes with the backup, connected and disconnected', async () => {
    await execute('skills.connect', { repo: THEIRS }); await execute('skills.disconnect', { repo: THEIRS })
    await setUpBackup(client()); await syncBackup(client())
    await newDevice()
    await setUpBackup(client()); await syncBackup(client())
    expect((await connectedRepos()).map(r => r.fullName)).toEqual([MINE])
    expect(readSkillsPrefs({ repos: { 'a/b': { fullName: 'a/b' }, x: 1 } }).repos).toEqual({ 'a/b': { fullName: 'a/b', branch: null, connected: true } })
  })
})

describe('The layout', () => {
  it('reads a head that YAML refuses, and one over several lines', () => {
    expect(readHead('---\nname: a\ndescription: Do it: now. Use when: ever.\n---\n')).toMatchObject({ name: 'a', description: 'Do it: now. Use when: ever.' })
    expect(readHead('---\nname: a\ndescription: >\n  One\n  two.\nlicense: x\n---\n')).toMatchObject({ description: 'One two.', block: 'description: >\n  One\n  two.' })
    expect(readHead('# x')).toBeNull()
    expect(useWhen('Does x.\n Use when a | b.')).toBe('Use when a \\| b.')
  })
  it('keeps what else is in the files, and takes a skill out again without a trace', () => {
    const head = readHead(md('lint'))!, agents = '# App\n\n## Skills\n\n| Skill | Use when |\n|---|---|\n| [`own`](x) | Mine |\n\n## After\n'
    const change = put({ ...EMPTY, agents }, [{ name: 'lint', repo: MINE, commit: 'a'.repeat(40), head, files: [] }], '2026-12-22')
    const text = (p: string) => (change.writes.find(w => w.path === p) as { text: string }).text
    expect(text('AGENTS.md')).toBe(agents.replace('| Mine |\n', '| Mine |\n| [`lint`](docs/ai/skills/lint/SKILL.md) | Use when lint is wanted. |\n'))
    expect(readUpstream(text('docs/ai/skills/UPSTREAM.md')).lint).toEqual({ from: `https://github.com/${MINE}`, commit: 'a'.repeat(40), copied: '2026-12-22' })
    const back = take({ ...EMPTY, agents: text('AGENTS.md'), index: text('docs/ai/skills/index.md'), upstream: text('docs/ai/skills/UPSTREAM.md') }, ['lint'])
    expect((back.writes.find(w => w.path === 'AGENTS.md') as { text: string }).text).toBe(agents)
  })
  it('adds a table where AGENTS.md has none', () => {
    const w = put({ ...EMPTY, agents: '# App\n' }, [{ name: 'lint', repo: MINE, commit: 'a'.repeat(40), head: readHead(md('lint'))!, files: [] }], 'd').writes
    expect((w.find(x => x.path === 'AGENTS.md') as { text: string }).text).toMatch(/^# App\n\n## Skills\n\n[\s\S]*\| Skill \| Use when \|\n\|---\|---\|\n\| \[`lint`\]/)
  })
})

/** Merges the newest pull request of the project's repo, as a person would. */
const merge = () => {
  const head = ctx.gh.repo(APP).pulls[0].headRefName, files = ctx.gh.files(APP, head), now = ctx.gh.files(APP)
  ctx.gh.push(APP, { ...Object.fromEntries(Object.keys(now).filter(p => !(p in files)).map(p => [p, null])), ...files })
}
const copies = async () => copiesIn(client(), (await repoCopies(client(), APP)).state, (await loadLibraries(client())).libraries)

describe('In a project’s repo', () => {
  let projectId = ''
  beforeEach(async () => { ctx.gh.addRepo(APP, { files: { 'AGENTS.md': '# App\n' } }); projectId = (await project({ repo: APP })).id })
  it('a skill is added by pull request, updated when it is behind, and removed', async () => {
    await runRepoAction('skill.add', { projectId, skills: ['lint', 'plan'] }, 'octo')
    expect(ctx.gh.files(APP), 'the default branch is left alone').toEqual({ 'AGENTS.md': '# App\n' })
    expect(ctx.gh.modes['docs/ai/skills/lint/run.sh']).toBe('100755')
    merge()
    const files = ctx.gh.files(APP)
    expect(files['.claude/skills/lint/SKILL.md']).toBe(pointer('lint', readHead(md('lint'))!))
    expect(files['.agents/skills/lint/SKILL.md']).toBe(files['.claude/skills/lint/SKILL.md'])
    expect((await copies()).map(c => c.state)).toEqual(['current', 'current'])
    await expect(runRepoAction('skill.add', { projectId, skills: ['lint'] }, 'octo')).rejects.toThrow('already in this project')

    ctx.gh.push(MINE, { 'README.md': '# Other' })
    expect((await copies()).map(c => c.state), 'a commit that didn’t touch them').toEqual(['current', 'current'])
    ctx.gh.push(MINE, { 'skills/lint/run.sh': null, 'skills/lint/new.md': 'new' })
    expect((await copies()).map(c => c.state)).toEqual(['behind', 'current'])
    await runRepoAction('skill.update', { projectId }, 'octo'); merge()
    expect(Object.keys(ctx.gh.files(APP)).filter(p => p.startsWith('docs/ai/skills/lint/')).sort()).toEqual(['docs/ai/skills/lint/SKILL.md', 'docs/ai/skills/lint/new.md'])
    expect((await copies())[0].state).toBe('current')

    await runRepoAction('skill.remove', { projectId, skills: ['lint'] }, 'octo'); merge()
    expect(Object.keys(ctx.gh.files(APP)).filter(p => p.includes('lint'))).toEqual([])
    expect((await copies()).map(c => c.skill)).toEqual(['plan'])
  })
  it('one edited there is never written over', async () => {
    await runRepoAction('skill.add', { projectId, skills: ['lint'] }, 'octo'); merge()
    ctx.gh.push(APP, { 'docs/ai/skills/lint/SKILL.md': md('lint', 'Ours') })
    ctx.gh.push(MINE, { 'skills/lint/SKILL.md': md('lint', 'New') })
    expect((await copies())[0]).toMatchObject({ state: 'edited', edited: ['docs/ai/skills/lint/SKILL.md'] })
    await expect(runRepoAction('skill.update', { projectId }, 'octo')).rejects.toThrow('edited in this project')
    await expect(runRepoAction('skill.remove', { projectId, skills: ['lint'] }, 'octo')).rejects.toThrow('would lose that')
    await execute('skills.disconnect', { repo: MINE })
    expect((await copies())[0].state).toBe('gone')
  })
  it('one with the same name from another repo is refused', async () => {
    await execute('skills.connect', { repo: THEIRS })
    await runRepoAction('skill.add', { projectId, skills: [`${MINE}:lint`] }, 'octo'); merge()
    await expect(runRepoAction('skill.add', { projectId, skills: [`${THEIRS}:lint`] }, 'octo')).rejects.toThrow(`from ${MINE}`)
  })
  it('an agent’s request gives what was shown, though the skill changed since', async () => {
    const tools = agentTools({ openPage() {} })
    const asked = runTool(tools, 'repo_write', { changes: [{ action: 'skill.add', input: { projectId, skills: ['lint'] } }] }, agent)
    let a: Approval | undefined
    while (!a) { await new Promise(r => setTimeout(r, 20)); a = (await db.approvals.toArray())[0] }
    ctx.gh.push(MINE, { 'skills/lint/SKILL.md': md('lint', 'Something else') })
    expect((await decideApproval(a.id, 'once')).error).toBeUndefined()
    await asked; merge()
    expect(ctx.gh.files(APP)['docs/ai/skills/lint/SKILL.md']).toBe(md('lint'))
    expect((await copies())[0].state).toBe('behind')
  })
})

describe('Changing a skills repo', () => {
  it('edits a skill, and refuses one that changed since it was opened', async () => {
    const { skill } = await findSkill('lint'), was = skill.files.find(f => f.path === 'run.sh')!.sha
    await runRepoAction('skill.edit', { repo: MINE, skill: 'lint', files: [{ path: 'run.sh', content: 'echo\n', was }, { path: 'ref/a.md', content: 'a' }] }, 'octo')
    expect(ctx.gh.files(MINE)).toMatchObject({ 'skills/lint/run.sh': 'echo\n', 'skills/lint/ref/a.md': 'a' })
    await expect(runRepoAction('skill.edit', { repo: MINE, skill: 'lint', files: [{ path: 'run.sh', content: 'x', was }] }, 'octo')).rejects.toThrow('in the meantime')
    await expect(runRepoAction('skill.edit', { repo: MINE, skill: 'lint', files: [{ path: 'SKILL.md', content: md('other') }] }, 'octo')).rejects.toThrow('keep the name')
    await expect(runRepoAction('skill.edit', { repo: MINE, skill: 'lint', files: [{ path: '../x', content: 'x' }] }, 'octo')).rejects.toThrow('inside')
  })
  it('creates one beside the others, that can be read again', async () => {
    const description = 'Says: "yes" # really. Use when asked.'
    await runRepoAction('skill.create', { repo: MINE, name: 'yes', description }, 'octo')
    expect((await findSkill('yes')).skill).toMatchObject({ dir: 'skills/yes', description })
    expect(readHead(newSkillText('a', 'Plain words. Use when x.', ''))!.block).toBe('description: Plain words. Use when x.')
    await expect(runRepoAction('skill.create', { repo: MINE, name: 'Lint', description }, 'octo')).rejects.toThrow('already has')
  })
  it('isn’t offered where the account can’t write', async () => {
    await execute('skills.connect', { repo: THEIRS })
    await expect(runRepoAction('skill.create', { repo: THEIRS, name: 'x', description: 'y' }, 'octo')).rejects.toThrow('can’t change')
  })
})

describe('On this computer, with the MCP server', () => {
  const tools = agentTools({ openPage() {} })
  const call = (name: string, args: unknown) => runTool(tools, name, args, agent)
  const folder = () => { const dir = mkdtempSync(path.join(tmpdir(), 'devflow-skills-')); execFileSync('git', ['init', '-q', dir]); return dir }
  const run = async (args: object, dir: string) => { const r = await projectSkills(args, call, dir); if (r.isError) throw new Error(r.content[0].text); return JSON.parse(r.content[0].text) }
  it('adds, updates and removes copies in the project', async () => {
    const dir = folder(), at = (p: string) => path.join(dir, p)
    writeFileSync(at('AGENTS.md'), '# App\n'); mkdirSync(at('src'))
    expect(await run({ do: 'add', skills: ['lint'] }, at('src'))).toMatchObject({ project: dir, added: [{ skill: 'lint', from: MINE }] })
    expect(readFileSync(at('docs/ai/skills/lint/SKILL.md'), 'utf8')).toBe(md('lint'))
    expect(statSync(at('docs/ai/skills/lint/run.sh')).mode & 0o111).toBeTruthy()
    expect((await run({ do: 'status' }, dir)).skills).toMatchObject([{ skill: 'lint', state: 'current' }])
    ctx.gh.push(MINE, { 'skills/lint/run.sh': null, 'skills/lint/SKILL.md': md('lint', 'New') })
    expect(await run({ do: 'update' }, dir)).toMatchObject({ updated: [{ skill: 'lint' }], deleted: ['docs/ai/skills/lint/run.sh'] })
    writeFileSync(at('docs/ai/skills/lint/SKILL.md'), 'mine')
    await expect(run({ do: 'remove', skills: ['lint'] }, dir)).rejects.toThrow('would lose that')
    writeFileSync(at('docs/ai/skills/lint/SKILL.md'), md('lint', 'New'))
    await run({ do: 'remove', skills: ['lint'] }, dir)
    expect([existsSync(at('docs/ai/skills/lint')), existsSync(at('.claude/skills/lint'))]).toEqual([false, false])
  })
  it('sends a large file whole, in parts', async () => {
    const dir = folder(), big = Buffer.alloc(1_300_000, 0).map((_, i) => (i * 31) % 251)
    ctx.gh.push(MINE, { 'skills/plan/big.bin': Buffer.from(big) })
    await run({ do: 'add', skills: ['plan'] }, dir)
    expect(readFileSync(path.join(dir, 'docs/ai/skills/plan/big.bin')).equals(Buffer.from(big))).toBe(true)
  })
  it('tells an old server to restart, and lists only what agents use', async () => {
    expect(await call('skill_project', { do: 'status' })).toMatchObject({ isError: true })
    const names = toolList(tools).map(t => t.name)
    expect(names).toEqual(expect.arrayContaining(['skills', 'skill_project', 'skill_write']))
    expect(names).not.toContain('skill_files')
    expect(JSON.parse((await call('skills', { find: 'plan' })).content[0].text).repos).toBeTruthy()
  })
})
