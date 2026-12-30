import { describe, expect, it } from 'vitest'
import { runRepoAction, requestRepoActions } from '@devflow/core/actions/repoActions'
import { refreshRepo } from '@devflow/core/github/automation'
import { parsePatch, splitRows, languageOf } from '@devflow/core/github/diff'
import * as reads from '@devflow/core/github/reads'
import { allows } from '@devflow/core/github/scopes'
import { pullBody, pullTitle } from '@devflow/modules/github/ui/pullText'
import { client, ctx, db, project } from '../../../tests/support/helpers'

const REPO = 'octo/app'
const setup = async () => {
  ctx.gh.addRepo(REPO, { files: { 'README.md': '# App\n', 'src/a.ts': 'one\ntwo\n' } })
  const p = await project({ repo: REPO })
  await refreshRepo(p)
  return p
}
const act = (name: string, input: Record<string, unknown>) => runRepoAction(name, input, 'octo')

describe('diffs', () => {
  it('numbers the lines on both sides and keeps review positions', () => {
    const hunks = parsePatch('@@ -1,3 +1,3 @@ function x() {\n a\n-b\n+B\n c\n@@ -10,1 +10,2 @@\n z\n+y\n\\ No newline at end of file')
    expect(hunks).toHaveLength(2)
    expect(hunks[0].header).toBe('function x() {')
    expect(hunks[0].lines.map(l => [l.kind, l.old, l.new, l.position])).toEqual([['ctx', 1, 1, 1], ['del', 2, null, 2], ['add', null, 2, 3], ['ctx', 3, 3, 4]])
    expect(hunks[1].lines.map(l => [l.kind, l.old, l.new, l.position])).toEqual([['ctx', 10, 10, 6], ['add', null, 11, 7]])
    expect(parsePatch(null)).toEqual([])
  })
  it('lines removed and added face each other side by side', () => {
    const rows = splitRows(parsePatch('@@ -1,3 +1,2 @@\n-a\n-b\n+A\n c')[0].lines)
    expect(rows.map(r => [r.left?.text ?? null, r.right?.text ?? null])).toEqual([['a', 'A'], ['b', null], ['c', 'c']])
  })
  it('knows languages by file name', () => {
    expect(languageOf('src/App.tsx')).toBe('typescript')
    expect(languageOf('Dockerfile')).toBe('bash')
    expect(languageOf('notes.unknown')).toBeNull()
  })
})

describe('reading any branch', () => {
  it('lists another branch’s commits, a commit’s diff and a compare', async () => {
    await setup()
    ctx.gh.repo(REPO).refs.set('feature', ctx.gh.repo(REPO).refs.get('main')!)
    ctx.gh.push(REPO, { 'src/a.ts': 'one\nTWO\n' }, 'Shout two', 'feature')
    const list = await reads.commits(REPO, 'feature', 1, undefined, client())
    expect(list.items.map(c => c.message)).toEqual(['Shout two', 'edit'])
    const c = await reads.commit(REPO, list.items[0].sha, client())
    expect(c.files.map(f => [f.filename, f.status])).toEqual([['src/a.ts', 'modified']])
    expect(parsePatch(c.files[0].patch).flatMap(h => h.lines).some(l => l.kind === 'add' && l.text === 'TWO')).toBe(true)
    const cmp = await reads.compare(REPO, 'main', 'feature', client())
    expect(cmp).toMatchObject({ status: 'ahead', ahead: 1, behind: 0 })
    expect(cmp.commits.map(x => x.message)).toEqual(['Shout two'])
  })
  it('reads the tree and a file at a branch, text or binary', async () => {
    await setup()
    const t = await reads.tree(REPO, 'main', client())
    expect(t.items.map(i => i.path).sort()).toEqual(['README.md', 'src/a.ts'])
    expect((await reads.file(REPO, 'src/a.ts', 'main', client()))?.text).toBe('one\ntwo\n')
    ctx.gh.push(REPO, { 'logo.png': Buffer.from([0x89, 0x50, 0, 1]) }, 'logo')
    const png = await reads.file(REPO, 'logo.png', 'main', client())
    expect(png).toMatchObject({ text: null, base64: expect.any(String) })
    expect(await reads.file(REPO, 'nope.txt', 'main', client())).toBeNull()
  })
})

describe('branches, tags and releases', () => {
  it('renames a branch, and restores a deleted one from its commit', async () => {
    const p = await setup()
    await act('branch.create', { projectId: p.id, name: 'wip' })
    await act('branch.rename', { projectId: p.id, name: 'wip', to: 'feature/login' })
    const repo = ctx.gh.repo(REPO)
    expect([...repo.refs.keys()].sort()).toEqual(['feature/login', 'main'])
    const sha = repo.refs.get('feature/login')!
    await act('branch.delete', { projectId: p.id, name: 'feature/login' })
    await act('branch.create', { projectId: p.id, name: 'feature/login', sha })
    expect(repo.refs.get('feature/login')).toBe(sha)
  })
  it('tags, publishes, edits and deletes a release; deleting always asks an agent', async () => {
    const p = await setup()
    await act('tag.create', { projectId: p.id, name: 'v0.1.0', from: 'main' })
    expect(ctx.gh.repo(REPO).tags.get('v0.1.0')).toBe(ctx.gh.repo(REPO).refs.get('main'))
    const r = await act('release.create', { projectId: p.id, tag: 'v1.0.0', target: 'main', notes: true })
    const id = (r.result as { id: number }).id
    expect((await reads.releaseByTag(REPO, 'v1.0.0', client()))?.body).toContain('What’s changed')
    await act('release.edit', { projectId: p.id, id, name: 'One', prerelease: true })
    expect(ctx.gh.repo(REPO).restReleases[0]).toMatchObject({ name: 'One', prerelease: true })
    const asked = await requestRepoActions([{ action: 'release.delete', input: { projectId: p.id, id } }], { agent: 'Claude', session: null })
    expect(asked.state).toBe('waiting')
    await act('release.delete', { projectId: p.id, id })
    expect(ctx.gh.repo(REPO).restReleases).toHaveLength(0)
    await act('tag.delete', { projectId: p.id, name: 'v1.0.0' })
    expect(ctx.gh.repo(REPO).tags.has('v1.0.0')).toBe(false)
  })
})

describe('pull requests', () => {
  const withPull = async () => {
    const p = await setup()
    const pull = ctx.gh.addPull(REPO, { title: 'Login', headRefName: 'login' })
    await refreshRepo((await db.projects.get(p.id))!)
    return { p, pull }
  }
  it('edits, turns into a draft and back, updates the branch and asks for reviews', async () => {
    const { p, pull } = await withPull()
    await act('pr.edit', { projectId: p.id, number: pull.number, title: 'Log in', base: 'dev' })
    expect(pull).toMatchObject({ title: 'Log in', baseRefName: 'dev' })
    await act('pr.draft', { projectId: p.id, number: pull.number, draft: true })
    expect(pull.isDraft).toBe(true)
    await act('pr.draft', { projectId: p.id, number: pull.number, draft: false })
    expect(pull.isDraft).toBe(false)
    await expect(act('pr.update', { projectId: p.id, number: pull.number, sha: 'f'.repeat(40) })).rejects.toThrow(/head sha/)
    await act('pr.update', { projectId: p.id, number: pull.number, sha: pull.headRefOid })
    await act('pr.reviewers', { projectId: p.id, number: pull.number, add: ['ana', 'bo'] })
    await act('pr.reviewers', { projectId: p.id, number: pull.number, remove: ['bo'] })
    expect(ctx.gh.repo(REPO).reviewers.get(pull.number)).toEqual(['ana'])
  })
  it('opens with reviewers, assignees and labels, and stays open when one of them is refused', async () => {
    const p = await setup()
    const r = await act('pr.open', { projectId: p.id, title: 'Pay', head: 'pay', reviewers: ['ana'], assignees: ['octo'], labels: ['bug'] })
    const pull = ctx.gh.repo(REPO).pulls[0]
    expect(pull).toMatchObject({ number: (r.result as any).number, assignees: { nodes: [{ login: 'octo' }] }, labels: { nodes: [{ name: 'bug' }] } })
    expect(ctx.gh.repo(REPO).reviewers.get(pull.number)).toEqual(['ana'])
    ctx.gh.refuseReviewers = true
    const second = await act('pr.open', { projectId: p.id, title: 'Pay again', head: 'pay2', reviewers: ['nobody'], labels: ['bug'] })
    expect(second.summary).toMatch(/Opened PR .* but not its reviewers/)
    expect(ctx.gh.repo(REPO).pulls[0]).toMatchObject({ title: 'Pay again', labels: { nodes: [{ name: 'bug' }] } })
  })
  it('writes a title and text from the commits', () => {
    const c = (message: string) => ({ sha: '1', message, url: '', author: null, date: '' })
    expect([pullTitle('fix/cart-total', [c('a'), c('b')]), pullBody([c('a\n\nlong'), c('b')])]).toEqual(['Cart total', '- a\n- b'])
    expect([pullTitle('x', [c('Fix it\n\nWhy')]), pullBody([c('Fix it\n\nWhy')])]).toEqual(['Fix it', 'Why'])
    expect(pullBody(Array.from({ length: 25 }, () => c('a')), 300).split('\n').at(-1)).toBe('- …and 280 more')
  })
  it('refuses an edit that changes nothing', async () => {
    const { p, pull } = await withPull()
    await expect(act('pr.edit', { projectId: p.id, number: pull.number })).rejects.toThrow(/Say what to change/)
  })
})

it('tells which scopes a sign-in has', () => {
  expect(allows(undefined, 'workflow')).toBe(true)
  expect(allows(['repo'], 'workflow')).toBe(false)
  expect(allows(['repo'], 'security_events')).toBe(true)
  expect(allows(['admin:org'], 'read:org')).toBe(true)
})

describe('reviews, triage and Actions', () => {
  const withPull = async () => {
    const p = await setup()
    const pull = ctx.gh.addPull(REPO, { title: 'Login', headRefName: 'login' })
    await refreshRepo((await db.projects.get(p.id))!)
    return { p, pull }
  }
  it('sends a review with comments on lines, and resolves a thread', async () => {
    const { p, pull } = await withPull()
    await expect(act('pr.review', { projectId: p.id, number: pull.number, event: 'COMMENT' })).rejects.toThrow(/Say something/)
    await act('pr.review', { projectId: p.id, number: pull.number, event: 'REQUEST_CHANGES', body: 'Almost', comments: [{ path: 'src/a.ts', line: 2, startLine: 1, body: 'Rename' }] })
    expect(ctx.gh.repo(REPO).reviews[0]).toMatchObject({ event: 'REQUEST_CHANGES', body: 'Almost', comments: [{ path: 'src/a.ts', line: 2, start_line: 1, side: 'RIGHT', body: 'Rename' }] })
    await act('pr.review', { projectId: p.id, number: pull.number, event: 'APPROVE' })
    await act('pr.thread.resolve', { projectId: p.id, number: pull.number, threadId: 'T1' })
    expect(ctx.gh.resolved.T1).toBe(true)
    await act('pr.thread.resolve', { projectId: p.id, number: pull.number, threadId: 'T1', resolved: false })
    expect(ctx.gh.resolved.T1).toBe(false)
  })
  it('opens an issue with labels, assignees and a milestone, then changes them', async () => {
    const p = await setup()
    await act('label.create', { projectId: p.id, name: 'bug', color: '#D73A4A' })
    expect(ctx.gh.repo(REPO).labels[0]).toMatchObject({ name: 'bug', color: 'd73a4a' })
    await act('milestone.create', { projectId: p.id, title: 'v1', due: '2027-01-31' })
    expect(ctx.gh.repo(REPO).milestones[0]).toMatchObject({ title: 'v1', due_on: '2027-01-31T07:00:00Z' })
    const r = await act('issue.open', { projectId: p.id, title: 'Crash', labels: ['bug'], assignees: ['octo'], milestone: 1 })
    const n = (r.result as { number: number }).number
    const issue = ctx.gh.repo(REPO).issues.find(i => i.number === n)!
    expect(issue).toMatchObject({ milestone: 1, assignees: { nodes: [{ login: 'octo' }] }, labels: { nodes: [{ name: 'bug' }] } })
    await act('issue.edit', { projectId: p.id, number: n, labels: [], milestone: null })
    expect(issue).toMatchObject({ milestone: null, labels: { nodes: [] } })
    await act('issue.lock', { projectId: p.id, number: n, reason: 'resolved' })
    expect(ctx.gh.repo(REPO).locked.has(n)).toBe(true)
    await act('issue.react', { projectId: p.id, number: n, content: 'rocket' })
    expect(ctx.gh.repo(REPO).reactions).toEqual([{ at: `/issues/${n}/reactions`, content: 'rocket' }])
    await act('issue.close', { projectId: p.id, number: n, reason: 'duplicate' })
    await act('label.edit', { projectId: p.id, name: 'bug', to: 'defect' })
    expect(ctx.gh.repo(REPO).labels.map(l => l.name)).toEqual(['defect'])
    expect((await reads.labels(REPO, client())).map(l => l.name)).toEqual(['defect'])
    await act('milestone.edit', { projectId: p.id, number: 1, state: 'closed' })
    expect(ctx.gh.repo(REPO).milestones[0].state).toBe('closed')
  })
  it('asks an agent every time before deleting a label, a milestone or a comment', async () => {
    const p = await setup()
    for (const [action, input] of [['label.delete', { name: 'bug' }], ['milestone.delete', { number: 1 }], ['issue.comment.delete', { number: 1, commentId: 1 }], ['issue.transfer', { number: 1, to: 'octo/other' }], ['run.delete', { id: 5 }]] as const) {
      const r = await requestRepoActions([{ action, input: { projectId: p.id, ...input } }], { agent: 'Claude', session: null })
      expect(r.state, action).toBe('waiting')
    }
  })
  it('won’t move an issue to another owner’s repo', async () => {
    const p = await setup()
    await expect(act('issue.transfer', { projectId: p.id, number: 1, to: 'someone/else' })).rejects.toThrow(/same owner/)
  })
  it('re-runs, cancels and starts workflows', async () => {
    const p = await setup()
    await act('run.rerun', { projectId: p.id, id: 7, failedOnly: true })
    await act('run.rerun', { projectId: p.id, id: 7, jobId: 70 })
    await act('run.cancel', { projectId: p.id, id: 8 })
    await act('workflow.dispatch', { projectId: p.id, workflow: 'ci.yml', ref: 'main', inputs: { level: 'full' } })
    await act('workflow.enable', { projectId: p.id, workflow: 3, enabled: false })
    expect(ctx.gh.repo(REPO).actions).toEqual(['POST runs/7/rerun-failed-jobs', 'POST jobs/70/rerun', 'POST runs/8/cancel', 'POST workflows/ci.yml/dispatches main {"level":"full"}', 'PUT workflows/3/disable'])
  })
  it('reads the inputs of a workflow that can be run by hand, and folds log groups', async () => {
    await setup()
    ctx.gh.push(REPO, { '.github/workflows/deploy.yml': 'name: Deploy\non:\n  workflow_dispatch:\n    inputs:\n      env:\n        description: Where\n        type: choice\n        options: [staging, prod]\n        default: staging\n      dry:\n        type: boolean\n  push:\n' }, 'deploy')
    expect(await reads.dispatchInputs(REPO, '.github/workflows/deploy.yml', 'main', client())).toEqual([
      { key: 'env', description: 'Where', required: false, default: 'staging', type: 'choice', options: ['staging', 'prod'] },
      { key: 'dry', description: '', required: false, default: '', type: 'boolean', options: [] },
    ])
    ctx.gh.push(REPO, { '.github/workflows/ci.yml': 'on: push\n' }, 'ci')
    expect(await reads.dispatchInputs(REPO, '.github/workflows/ci.yml', 'main', client())).toBeNull()
    expect(reads.logSections('2026-01-01T00:00:00.0000000Z ##[group]Install\nnpm ci\n##[endgroup]\n##[error]boom')).toEqual([
      { title: 'Install', lines: ['npm ci'] }, { title: null, lines: ['##[error]boom'] },
    ])
  })
})

describe('the commit graph', () => {
  it('keeps a straight line, and opens and joins a lane for a merge', async () => {
    const { layoutGraph } = await import('@devflow/core/github/graph')
    // m merges f (a side branch off b) into c; then b, a.
    const { rows, lanes } = layoutGraph([
      { sha: 'm', parents: ['c', 'f'] },
      { sha: 'c', parents: ['b'] },
      { sha: 'f', parents: ['b'] },
      { sha: 'b', parents: ['a'] },
      { sha: 'a', parents: [] },
    ])
    expect(lanes).toBe(2)
    expect(rows.map(r => r.lane)).toEqual([0, 0, 1, 0, 0])
    expect(rows[0]).toMatchObject({ merge: true, top: [], bottom: [{ from: 0, to: 0 }, { from: 0, to: 1 }] })
    expect(rows[1].bottom).toEqual([{ from: 0, to: 0 }, { from: 1, to: 1 }])
    // f's parent b is already expected in lane 0: the side lane bends back into it.
    expect(rows[2]).toMatchObject({ top: [{ from: 0, to: 0 }, { from: 1, to: 1 }], bottom: [{ from: 1, to: 0 }, { from: 0, to: 0 }] })
    expect(rows[4]).toMatchObject({ top: [{ from: 0, to: 0 }], bottom: [] })
  })
})

describe('insights', () => {
  it('adds up weeks in a period, compares with the one before, and keeps everyone’s weeks', async () => {
    const { insightOf, change, WEEK } = await import('@devflow/core/github/insights')
    const now = Date.UTC(2026, 11, 17)
    const w = (ago: number, c: number) => ({ at: now - ago * WEEK, commits: c, additions: c * 10, deletions: c })
    const list = [
      { login: 'ana', avatar: null, commits: 0, additions: 0, deletions: 0, weeks: [w(10, 4), w(5, 2), w(2, 3), w(0, 1)] },
      { login: 'bo', avatar: null, commits: 0, additions: 0, deletions: 0, weeks: [w(10, 0), w(5, 0), w(2, 0), w(0, 5)] },
    ]
    const month = insightOf(list, 28, now)
    expect(month.weeks.map(x => x.commits)).toEqual([3, 6])
    expect(month.now).toEqual({ commits: 9, additions: 90, deletions: 9, people: 2 })
    expect(month.before).toEqual({ commits: 2, additions: 20, deletions: 2, people: 1 })
    expect(month.people.find(p => p.login === 'bo')!.weeks).toEqual([0, 5])
    expect(change(9, 2)).toBe(350)
    expect(change(3, 0)).toBeUndefined()
    const ever = insightOf(list, null, now)
    expect(ever.now.commits).toBe(15)
    expect(ever.before).toBeNull()
  })
  it('reads the stats GitHub works out, asking again while it counts', async () => {
    await setup()
    let asked = 0
    const real = ctx.gh.handle.bind(ctx.gh)
    ctx.gh.handle = async (m, u, b) => (u.includes('/stats/contributors') && asked++ === 0 ? { status: 202, body: {} } : real(m, u, b))
    const people = await reads.contributorStats(REPO, client(), async () => {})
    expect(asked).toBe(2)
    expect(people!.map(p => p.login)).toEqual(expect.arrayContaining(['octo', 'marisol-k', 'dev-ana']))
    expect(people![0].weeks).toHaveLength(40)
  })
})
