import { expect, test } from 'vitest'
import { ciTask, logEnd } from '@devflow/core/github/ciTask'

const at = '2026-12-23T10:00:00.1234567Z '
test('the end of a log is what leads up to the last error', () => {
  const log = [...Array.from({ length: 90 }, (_, i) => `line ${i}`), '##[group]Run npm test', '\u001b[31mexpected 1, got 2\u001b[0m', '##[endgroup]', '##[error]Process completed with exit code 1.', 'Post job cleanup.', 'git config --unset'].map(l => at + l).join('\r\n')
  const end = logEnd(log).split('\n')
  expect(end).toHaveLength(60)
  expect(end.slice(-3)).toEqual(['Run npm test', 'expected 1, got 2', 'Error: Process completed with exit code 1.'])
  expect(logEnd('a\nb')).toBe('a\nb')
  expect(logEnd('')).toBe('')
  expect(logEnd('x'.repeat(9000))).toHaveLength(6001)
})
test('a failed job becomes a task with its links and step', () => {
  const run = { name: 'Tests', number: 12, title: 'Retry deliveries', branch: 'main', sha: 'abcdef123456', url: 'https://gh.test/run/1' }
  const job = { name: 'unit', url: 'https://gh.test/job/2', steps: [{ number: 1, name: 'Install', status: 'completed', conclusion: 'success' }, { number: 2, name: 'npm test', status: 'completed', conclusion: 'failure' }] as any }
  const t = ciTask(run, job, '```\n##[error]Nope')
  expect(t).toMatchObject({ title: 'Fix unit on main', sourceUrl: 'https://gh.test/job/2' })
  expect(t.description).toContain('- Job: [unit](https://gh.test/job/2), at “npm test”')
  expect(t.description).toContain('````text\n```\nError: Nope\n````')
  expect(ciTask(run, job, '').description).not.toContain('End of the log')
})
