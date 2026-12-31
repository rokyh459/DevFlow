import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import '@devflow/core/actions/entities'
import '@devflow/core/actions/work'
import { execute } from '@devflow/core/actions/registry'
import { lengthText, startsIn, timeBySize, timeTaken } from '@devflow/core/model/cycle'
import { weekReview } from '@devflow/core/model/review'
import type { Project, Task } from '@devflow/core/model/schemas'
import { db } from '@devflow/core/database/db'

const run = async <T>(name: string, input: unknown) => (await execute(name, input) as { result: T }).result
test('the first start is kept, whoever makes it, and never made up', async () => {
  const p = await run<Project>('project.create', { name: 'Shop', key: 'SH' })
  const t = await run<Task>('task.create', { title: 'A “to In Progress” title', projectId: p.id })
  expect(t.startedAt).toBeUndefined()
  const first = (await run<Task>('task.update', { id: t.id, status: 'In Progress' })).startedAt
  expect(first).toBeTruthy()
  await run('task.update', { id: t.id, status: 'Todo' })
  const again = await run<Task>('task.update', { id: t.id, status: 'In Progress' })
  expect(again.startedAt).toBe(first)
  expect((await run<Task>('task.create', { title: 'B', projectId: p.id, status: 'In Progress' })).startedAt).toBeTruthy()
  // Straight to done: nobody knows how long it took.
  const c = await run<Task>('task.create', { title: 'C', projectId: p.id })
  expect(timeTaken(await run<Task>('task.update', { id: c.id, status: 'Done' }))).toBeNull()
  // In progress since before this was kept.
  await db.tasks.update(t.id, { startedAt: undefined })
  expect((await run<Task>('task.update', { id: t.id, status: 'In Review' })).startedAt).toBeUndefined()
  // Activity tells, in the words the actions really write.
  expect(startsIn(await db.activity.toArray()).get(t.id)).toBe(first)
  await expect(execute('task.update', { id: t.id, startedAt: '2020-01-01T00:00:00.000Z' })).rejects.toThrow()
})

const at = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).toISOString()
const task = (o: Partial<Task>) => ({ id: String(Math.random()), title: 'T', status: 'Todo', projectId: 'p', number: null, blockedBy: [], size: null, deletedAt: null, dueDate: null, completedAt: null, createdAt: at('2026-01-01'), updatedAt: at('2026-12-22'), ...o }) as unknown as Task

test('a start is read from Activity by its wording only', () => {
  const row = (summary: string, action = 'task.update', d = '2026-12-02') => ({ at: at(d), action, summary, targets: [{ type: 'task', id: 'x' }] })
  for (const s of ['Moved “x” to Todo', 'Added “Move to In Progress”', 'Moved “to In Progress” to Done']) expect(startsIn([row(s)]).size).toBe(0)
  expect(startsIn([row('Moved “x” to In Progress: PR #3 is open'), row('Started SH-1 “x”', 'task.start', '2026-12-01')]).get('x')).toBe(at('2026-12-01'))
  expect(startsIn([row('Moved “x” to Coding')], [{ title: 'Coding', base: 'In Progress' }]).size).toBe(1)
})
test('sizes have their usual time beside what they mean', () => {
  const done = (size: Task['size'], days: number) => task({ status: 'Done', size, startedAt: at('2026-12-01'), completedAt: new Date(Date.parse(at('2026-12-01')) + days * 86_400_000).toISOString() })
  const rows = timeBySize([done('S', 2), done('S', 4), done('S', 90), done('M', 1), done(null, 1)])
  expect(rows.map(r => [r.size, r.count, lengthText(r.middle), r.over])).toEqual([['S', 3, '4 days', true], ['M', 1, '1 day', false]])
  expect([30_000, 3_600_000, 36 * 3_600_000, 86_400_000 * 23].map(lengthText)).toEqual(['1 minute', '1 hour', '1½ days', '23 days'])
})
test('a week in review', () => {
  const project = { id: 'p', key: 'SH', name: 'Shop' } as Project
  const pull = (o: object) => ({ number: 1, title: 'One', url: 'https://gh.test/1', state: 'open', draft: false, checks: 'passing', mergeable: true, review: null, createdAt: at('2026-12-20'), mergedAt: null, ...o }) as any
  const wait = task({ id: 'w', title: 'Keys', number: 9 })
  const input = { from: '2026-12-14', to: '2026-12-20', today: '2026-12-23', projects: [project], milestones: [], tasks: [wait,
    task({ title: 'Pay [now](x)', number: 4, status: 'Done', size: 'M', startedAt: at('2026-12-15'), completedAt: at('2026-12-17') }), task({ title: 'Earlier', status: 'Done', completedAt: at('2026-12-13', 23) }),
    task({ title: 'Quiet', number: 5, status: 'In Progress', updatedAt: at('2026-12-10'), blockedBy: ['w'] }), task({ title: 'Late', number: 6, dueDate: '2026-12-22' }), task({ title: 'Gone', deletedAt: at('2026-12-16'), status: 'Done', completedAt: at('2026-12-16') })],
    pulls: [{ project, pulls: [pull({}), pull({ number: 2, title: 'Two', state: 'merged', mergedAt: at('2026-12-16') })] }] }
  const text = weekReview(input)
  expect(text).toMatch(/^1 task finished, 1 pull request merged\. 0 tasks added\./)
  expect(text).toContain('- **SH-4** Pay \\[now\\](x) (M, 2 days)')
  expect(text).toContain('- **SH-5** Quiet: in progress, nothing changed for 13 days; waits for **SH-9** Keys')
  expect(text).toMatch(/\*\*SH-6\*\* Late: was due /)
  expect(text).toContain('- Merged [#2](https://gh.test/1) Two')
  expect(text).toContain('- [#1](https://gh.test/1) One: waits for a review, open for 3 days')
  expect(text).toMatch(/## Stuck as of /)
  expect(text).not.toMatch(/Earlier|Gone|###/)
  expect(weekReview({ ...input, tasks: [], pulls: [], today: '2026-12-20' })).toContain('## Stuck\n\nNothing is stuck.')
})
