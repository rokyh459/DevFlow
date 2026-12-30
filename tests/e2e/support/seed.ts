import 'fake-indexeddb/auto'
import '@devflow/core/actions/entities'
import '@devflow/core/actions/work'
import '@devflow/core/github/automation'
import { execute } from '@devflow/core/actions/registry'
import { GitHub } from '@devflow/core/github/client'
import { setGitHubFactory } from '@devflow/core/github/token'
import { db as records } from '@devflow/core/database/db'
import { setAuth } from '@devflow/core/session'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import type { FakeGitHub } from '../../support/fakeGitHub'

const on = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

/** Fills the fake account with two real-looking projects, by working in DevFlow "on another computer" first. */
export async function seed(gh: FakeGitHub) {
  // Several specs in one worker share this database.
  await Promise.all(records.tables.map(t => t.clear()))
  await setAuth({ token: 't', login: gh.login, name: null, avatarUrl: null, method: 'token' })
  const client = new GitHub('t', gh.fetch)
  setGitHubFactory(() => client)
  const run = async (name: string, input: unknown, as: { actor?: string; session?: string } = {}) =>
    (await execute(name, input, { via: as.session ? 'agent' : 'ui', actor: as.actor ?? gh.login, session: as.session ?? null } as never)).result as any
  const agent = { actor: 'Claude Code', session: 's1' }

  gh.addRepo('octo/relay', { private: false, files: { 'README.md': '# Relay\n\nA small queue that delivers webhooks, retries them and shows what failed.\n\n## Run it\n\n```bash\nnpm install\nnpm run dev\n```\n\n- Retries with backoff\n- Signed payloads\n- One binary, SQLite inside\n' } })
  // Eleven weeks of earlier work, so the GitHub tab has a history to show.
  const now = gh.now
  for (const [week, count] of [2, 5, 3, 0, 4, 7, 6, 2, 3, 5, 4].entries()) for (let i = 0; i < count; i++) {
    gh.now = () => new Date(Date.now() - ((11 - week) * 7 + 5 - (i % 6)) * 86_400_000).toISOString()
    gh.push('octo/relay', { 'log.txt': `${week}.${i}` }, ['Tidy the delivery loop', 'Cover the queue with tests', 'Name the timeouts'][i % 3])
  }
  gh.now = now
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  const release = (tagName: string, name: string, days: number, more = {}) => ({ name, tagName, url: `https://github.com/octo/relay/releases/tag/${tagName}`, isDraft: false, isPrerelease: false, isLatest: false, publishedAt: ago(days), createdAt: ago(days), author: { login: gh.login }, ...more })
  gh.repo('octo/relay').releases = [release('v0.4.0-rc.1', 'v0.4.0-rc.1', 2, { isPrerelease: true }), release('v0.3.0', 'Signed payloads', 12, { isLatest: true }), release('v0.2.0', 'SQLite inside', 34)]
  const run1 = (name: string, conclusion: string, seconds: number, workflow = 'CI') => ({ __typename: 'CheckRun', name, status: 'COMPLETED', conclusion, detailsUrl: 'https://github.com/octo/relay/actions', startedAt: ago(0.1), completedAt: new Date(Date.parse(ago(0.1)) + seconds * 1000).toISOString(), checkSuite: { workflowRun: { workflow: { name: workflow } } } })
  gh.repo('octo/relay').checks = [run1('test', 'SUCCESS', 168), run1('lint', 'SUCCESS', 41), run1('build', 'SUCCESS', 95), run1('publish', 'SKIPPED', 0, 'Release')]
  for (const m of ['Add signature check to incoming requests', 'Split the delivery loop from the HTTP server', 'REL-4 Store attempts with their response codes']) gh.push('octo/relay', { 'x.txt': m }, m)
  gh.push('octo/relay', { 'y.txt': '1' }, 'REL-7 First pass at the retry schedule', 'rel-7-retry-schedule')
  const bug = { name: 'bug', color: 'd73a4a' }, docs = { name: 'docs', color: '0075ca' }
  gh.addIssue('octo/relay', { title: 'Deliveries stall when the receiver never closes the connection', author: { login: 'marisol-k' }, labels: { nodes: [bug] }, comments: { totalCount: 3 }, body: 'After about 40 open sockets nothing is delivered any more. `lsof` shows them all in **ESTABLISHED**.' })
  gh.addIssue('octo/relay', { title: 'Explain how to verify signatures in Go', author: { login: 'tundeo' }, labels: { nodes: [docs] } })
  gh.addPull('octo/relay', { labels: { nodes: [{ name: 'delivery', color: '5319e7' }] }, comments: { totalCount: 4 }, title: 'REL-7 Retry failed deliveries with backoff', headRefName: 'rel-7-retry-schedule', additions: 214, deletions: 38, changedFiles: 7, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] }, body: 'Retries after 10 s, 1 min, 10 min and 1 h, then gives up and marks the delivery **failed**.' })
  gh.addPull('octo/relay', { title: 'Bump sqlite driver to 11.4', author: { login: 'marisol-k' }, headRefName: 'deps/sqlite', reviewDecision: 'REVIEW_REQUIRED', reviewRequests: { nodes: [{ requestedReviewer: { login: gh.login } }] } })

  const relay = await run('project.create', { name: 'Relay', goal: 'Webhooks arrive, or someone knows why they didn’t.', repo: 'octo/relay', color: '#4f6ef7', targetDate: on(62), description: 'Runs on one small server. Customers point their senders at `/in/<endpoint>`.' })
  await run('roadmap.apply', { projectId: relay.id, phases: [
    { title: 'Foundations', goal: 'One request in, one delivery out.', milestones: [
      { title: 'Deliver a webhook', finishLine: 'A posted payload reaches the receiver unchanged', startDate: on(-58), targetDate: on(-40), tasks: [
        { title: 'Accept and store incoming requests', status: 'Done', size: 'M' }, { title: 'Deliver from the queue', status: 'Done', size: 'M' }] },
      { title: 'See what happened', finishLine: 'Every attempt shows its response code', targetDate: on(-18), tasks: [
        { title: 'Settle on a schema for attempts', status: 'Done', size: 'S' }, { title: 'Store attempts with their response codes', status: 'Done', size: 'S' }, { title: 'List deliveries per endpoint', status: 'Done', size: 'L' }] }] },
    { title: 'Reliable', goal: 'Nothing is lost when a receiver is down.', milestones: [
      { title: 'Retries', finishLine: 'A receiver that is down for an hour misses nothing', targetDate: on(9), tasks: [
        { ref: 'limits', title: 'Time out slow receivers', status: 'Todo', priority: 'High', size: 'S', dueDate: on(1), labels: ['delivery'] },
        { ref: 'retry', title: 'Retry failed deliveries with backoff', status: 'In Progress', priority: 'Urgent', size: 'L', labels: ['delivery'], description: 'Four attempts over about an hour. After the last one the delivery is **failed** and shows up in the list.\n\nThe schedule lives in `retry.ts`, so it can be tested without waiting.', acceptance: [{ text: 'Waits 10 s, 1 min, 10 min, 1 h', done: true }, { text: 'A restart doesn’t lose the schedule', done: false }, { text: 'Failed deliveries can be sent again by hand', done: false }],
          subtasks: [{ title: 'Persist the next attempt time' }, { title: 'Pick up due attempts on start' }] },
        { title: 'Send a failed delivery again by hand', blockedBy: ['retry'], size: 'S' }] },
      { title: 'Know when it breaks', finishLine: 'The owner hears about a failing endpoint within 5 minutes', targetDate: on(30), tasks: [
        { title: 'Email the owner after three failures', blockedBy: ['retry'], size: 'M' }, { title: 'Pause an endpoint that keeps failing', size: 'M' }] }] },
    { title: 'Open to others', goal: 'Someone else can run it without asking us.', milestones: [
      { title: 'Install in five minutes', finishLine: 'A stranger gets from README to first delivery in 5 minutes', targetDate: on(62), tasks: [
        { title: 'Publish a container image', size: 'M' }, { title: 'Write the quick start', size: 'S', labels: ['docs'] }] }, { title: 'First outside user', tasks: [] }] },
  ] })
  const { db } = await import('@devflow/core/database/db')
  for (const m of (await db.milestones.where('projectId').equals(relay.id).toArray()).slice(0, 5)) if (['Deliver a webhook', 'See what happened'].includes(m.title)) await run('milestone.complete', { id: m.id })
  const find = async (title: string) => (await db.tasks.toArray()).find(t => t.title === title)!
  const retry = await find('Retry failed deliveries with backoff')
  await run('task.update', { id: (await find('Persist the next attempt time')).id, status: 'Done' })
  await run('task.start', { id: retry.id }, agent)
  await run('task.log', { id: retry.id, text: 'The schedule is in `retry.ts` with tests for all four waits. Next: picking up due attempts when the server starts.' }, agent)
  await run('task.link', { id: retry.id, link: { kind: 'branch', repo: 'octo/relay', ref: 'rel-7-retry-schedule' } })
  await run('note.create', { projectId: relay.id, title: 'SQLite stays', kind: 'decision', pinned: true, body: 'We looked at Postgres and Redis. One file that can be copied is worth more to the people who run this than throughput they won’t reach.\n\n- Up to about **400 deliveries a second** on the small server\n- Backups are `cp`' }, agent)
  await run('note.create', { projectId: relay.id, title: 'Questions for Marisol', body: '1. Do receivers ever need the original headers?\n2. Is an hour of retries enough over a weekend?' })
  await run('note.create', { projectId: relay.id, title: 'How the payload is signed', body: `${'Each delivery carries a signature made from the time it was sent and the raw body, so a receiver can tell it came from us and wasn’t changed or replayed on the way. '.repeat(3)}\n\n## Checking it\n\n1. Read the time from the header\n2. Join it to the raw body with a dot\n3. Compare in constant time\n\n\`\`\`ts\nconst expected = createHmac('sha256', secret).update(\`\${time}.\${body}\`).digest('hex')\n\`\`\`\n\n${'Old secrets keep working for a day after they are changed, so nobody has to switch at the same minute. '.repeat(4)}` })
  const pause = await find('Pause an endpoint that keeps failing')
  await run('task.handoff', { id: pause.id, done: 'Counting failures per endpoint, in `endpoints.ts`.', next: 'Set the limit.' }, agent)
  await run('task.handoff', { id: pause.id, done: 'Failures in a row are counted per endpoint (`src/endpoints.ts`), with tests. The count goes back to zero on the first success.', next: 'Stop sending once `failuresInARow` reaches 10: check it in `deliver()` before the request goes out, and set `pausedAt`.', watchOut: 'A 410 should pause at once. Don’t count timeouts during our own deploys: the server closes open requests.', branch: 'rel-9-pause-endpoints' }, agent)
  await run('note.create', { projectId: relay.id, kind: 'handoff', title: 'Handoff', body: '**Done**\n\nDeliveries and the log page work from start to finish.\n\n**Next**\n\nFinish the retry milestone before anything in “Open to others”.' }, agent)
  const { starter } = await import('@devflow/core/docs/templates')
  await run('doc.create', { projectId: relay.id, title: 'How Relay works', description: 'One process, one file, and a queue between them.', format: 'md', template: 'blank', body: `Relay stores every request before it answers, then delivers from that queue. A crash can delay a delivery, never lose it.

## The path of a request

The sender gets its answer as soon as the request is stored. Everything after that happens without it.

\`\`\`mermaid title="From sender to receiver"
flowchart LR
  A[Sender] --> B(HTTP server) -->|stores| C[(SQLite)]
  C --> D(Delivery loop) --> E{Answered?}
  E -->|yes| F[Delivered]
  E -.->|no, try later| C
\`\`\`

## Numbers

| Attempts | Time limit | Deliveries a second |
|---|---|---|
| 4, over about an hour | 10 s per attempt | 400 on the small server |

> [!WARNING]
> **Order isn’t kept.** A retried delivery can arrive after a newer one. Receivers should compare the timestamp.

## Where it stands

::roadmap` }, agent)
  await run('doc.create', { projectId: relay.id, title: 'Retry schedule', format: 'md', template: 'decision', body: starter('decision') })
  await run('doc.attach', { projectId: relay.id, name: 'deliveries.csv', mime: 'text/csv', data: Buffer.from('endpoint,sent,failed\norders,18204,12\nbilling,4411,0\n"stock, EU",920,37\n').toString('base64') })

  const home = await run('project.create', { name: 'Home lab', goal: 'Everything in the cupboard survives a power cut.', color: '#2f9e6b' })
  await run('roadmap.apply', { projectId: home.id, phases: [{ title: 'Backups', milestones: [{ title: 'Nightly copies off-site', targetDate: on(-4), tasks: [{ title: 'Choose where the copies go', status: 'Done' }, { title: 'Restore one to prove it works', size: 'M', dueDate: on(-4) }] }] }] })
  await run('task.create', { projectId: null, title: 'Ask the ISP about a fixed address' })
  await run('task.capture', { title: 'Read: how SQLite handles many writers', sourceUrl: 'https://sqlite.org/wal.html' })
  await run('snippet.create', { title: 'Copy a live SQLite file', language: 'bash', tags: ['sqlite'], body: 'sqlite3 relay.db ".backup \'copy.db\'"\nscp copy.db backup:/srv/relay/$(date +%F).db' })
  await run('snippet.create', { title: 'Check a signature', language: 'typescript', tags: ['relay'], projectId: relay.id, body: "const mac = createHmac('sha256', secret).update(body).digest()\nreturn timingSafeEqual(mac, Buffer.from(header, 'hex'))" })
  await setUpBackup(client)
  await syncBackup(client)
  return { relay, home, retry }
}

/** Approvals never leave a computer, so a waiting one is put straight into the open page's database. */
export const approval = (projectId: string) => ({
  id: '01WAITING', at: new Date().toISOString(), expiresAt: new Date(Date.now() + 28 * 60_000).toISOString(), status: 'waiting', agent: 'Claude Code', session: 's1', projectId, repo: 'octo/relay', always: false,
  items: [{ action: 'pr.open', input: {}, title: 'Open a pull request: REL-7 Retry failed deliveries with backoff', details: [{ label: 'From', text: 'rel-7-retry-schedule into main' }, { label: 'Text', text: 'Retries after 10 s, 1 min, 10 min and 1 h, then marks the delivery failed.\n\nThe next attempt time is stored, so a restart picks up where it was.\n\nCloses #1' }] }],
})
