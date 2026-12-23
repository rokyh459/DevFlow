import { cleanLog } from '../agent/compact'
import type { Job, Run } from './reads'

const LINES = 60, CHARS = 6000
/** The part of a job's log that says what broke: what leads up to the last error, since cleaning up comes after it. */
export function logEnd(log: string): string {
  const lines = cleanLog(log).split(/\r?\n/).filter(l => !/^##\[(end)?group\]\s*$/.test(l))
  const error = lines.map(l => /^##\[error\]/.test(l)).lastIndexOf(true)
  let from = error < 0 ? lines : lines.slice(0, error + 1)
  from = from.slice(-LINES).map(l => l.replace(/^##\[error\]/, 'Error: ').replace(/^##\[\w+\]/, ''))
  const text = from.join('\n').trim()
  return text.length > CHARS ? `…${text.slice(-CHARS)}` : text
}

/** What a failed job becomes as a task, before the person has looked it over. */
export function ciTask(run: Pick<Run, 'name' | 'number' | 'title' | 'branch' | 'sha' | 'url'>, job: Pick<Job, 'name' | 'url' | 'steps'>, log: string) {
  const step = job.steps.find(s => s.conclusion === 'failure' || s.conclusion === 'timed_out'), end = logEnd(log)
  const fence = '`'.repeat(Math.max(3, ...[...end.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return {
    title: `Fix ${job.name}${run.branch ? ` on ${run.branch}` : ''}`,
    description: [
      [`- Run: [${run.name} #${run.number}](${run.url}), “${run.title}”`, `- Job: [${job.name}](${job.url})${step ? `, at “${step.name}”` : ''}`, `- Commit: ${run.sha.slice(0, 7)}${run.branch ? ` on ${run.branch}` : ''}`].join('\n'),
      end && `### End of the log\n\n${fence}text\n${end}\n${fence}`,
    ].filter(Boolean).join('\n\n'),
    sourceUrl: job.url,
  }
}
