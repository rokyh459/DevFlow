import type { Commit } from '@devflow/core/github/repo'

/** Commits named in the description it starts with. */
const MOST_LINES = 20

const subject = (c: Commit) => c.message.split('\n')[0]
/** A title for a pull request from its commits: the only commit's subject, or the branch name made readable. */
export function pullTitle(head: string, commits: Commit[] = []) {
  if (commits.length === 1) return subject(commits[0])
  const words = head.replace(/^(feature|feat|fix|chore|bugfix|hotfix|docs|refactor)\//i, '').replace(/[-_/]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : head
}
/** The only commit's text, or a list of the commits. `total` can be more than the commits GitHub gave. */
export function pullBody(commits: Commit[] = [], total = commits.length) {
  if (commits.length === 1) return commits[0].message.split('\n').slice(1).join('\n').trim()
  const lines = commits.slice(0, MOST_LINES).map(c => `- ${subject(c)}`)
  return [...lines, ...(total > lines.length && lines.length ? [`- …and ${total - lines.length} more`] : [])].join('\n')
}
