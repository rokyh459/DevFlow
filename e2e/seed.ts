import 'fake-indexeddb/auto'
import '../src/core/actions/entities'
import '../src/core/actions/work'
import '../src/core/github/automation'
import { execute } from '../src/core/actions/registry'
import { GitHub, setGitHubFactory } from '../src/core/github/client'
import { setAuth } from '../src/core/session'
import { setUpBackup } from '../src/core/sync/backup'
import { syncBackup } from '../src/core/sync/engine'
import type { FakeGitHub } from '../tests/fakeGitHub'

const on = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

/** Fills the fake account with two real-looking projects, by working in DevFlow "on another computer" first. */
export async function seed(gh: FakeGitHub) {
  await setAuth({ token: 't', login: gh.login, name: null, avatarUrl: null, method: 'token' })
  const client = new GitHub('t', gh.fetch)
  setGitHubFactory(() => client)
  const run = async (name: string, input: unknown, as: { actor?: string; session?: string } = {}) =>
    (await execute(name, input, { via: as.session ? 'agent' : 'ui', actor: as.actor ?? gh.login, session: as.session ?? null } as never)).result as any
  const agent = { actor: 'Claude Code', session: 's1' }

  gh.addRepo('octo/relay', { private: false, files: { 'README.md': '# Relay\n\nA small queue that delivers webhooks, retries them and shows what failed.\n\n## Run it\n\n```bash\nnpm install\nnpm run dev\n```\n\n- Retries with backoff\n- Signed payloads\n- One binary, SQLite inside\n' } })
  for (const m of ['Add signature check to incoming requests', 'Split the delivery loop from the HTTP server', 'REL-4 Store attempts with their response codes']) gh.push('octo/relay', { 'x.txt': m }, m)
  gh.push('octo/relay', { 'y.txt': '1' }, 'REL-7 First pass at the retry schedule', 'rel-7-retry-schedule')
  const bug = { name: 'bug', color: 'd73a4a' }, docs = { name: 'docs', color: '0075ca' }
  gh.addIssue('octo/relay', { title: 'Deliveries stall when the receiver never closes the connection', author: { login: 'marisol-k' }, labels: { nodes: [bug] }, comments: { totalCount: 3 }, body: 'After about 40 open sockets nothing is delivered any more. `lsof` shows them all in **ESTABLISHED**.' })
  gh.addIssue('octo/relay', { title: 'Explain how to verify signatures in Go', author: { login: 'tundeo' }, labels: { nodes: [docs] } })
  gh.addPull('octo/relay', { title: 'REL-7 Retry failed deliveries with backoff', headRefName: 'rel-7-retry-schedule', additions: 214, deletions: 38, changedFiles: 7, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] }, body: 'Retries after 10 s, 1 min, 10 min and 1 h, then gives up and marks the delivery **failed**.' })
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
  const { db } = await import('../src/database/db')
  for (const m of (await db.milestones.where('projectId').equals(relay.id).toArray()).slice(0, 5)) if (['Deliver a webhook', 'See what happened'].includes(m.title)) await run('milestone.complete', { id: m.id })
  const find = async (title: string) => (await db.tasks.toArray()).find(t => t.title === title)!
  const retry = await find('Retry failed deliveries with backoff')
  await run('task.update', { id: (await find('Persist the next attempt time')).id, status: 'Done' })
  await run('task.start', { id: retry.id }, agent)
  await run('task.log', { id: retry.id, text: 'The schedule is in `retry.ts` with tests for all four waits. Next: picking up due attempts when the server starts.' }, agent)
  await run('task.link', { id: retry.id, link: { kind: 'branch', repo: 'octo/relay', ref: 'rel-7-retry-schedule' } })
  await run('note.create', { projectId: relay.id, title: 'SQLite stays', kind: 'decision', pinned: true, body: 'We looked at Postgres and Redis. One file that can be copied is worth more to the people who run this than throughput they won’t reach.\n\n- Up to about **400 deliveries a second** on the small server\n- Backups are `cp`' }, agent)
  await run('note.create', { projectId: relay.id, title: 'Questions for Marisol', body: '1. Do receivers ever need the original headers?\n2. Is an hour of retries enough over a weekend?' })
  const { starter } = await import('../src/core/docs/templates')
  await run('doc.create', { projectId: relay.id, title: 'How Relay works', format: 'html', template: 'blank', body: `<df-hero title="How Relay works" subtitle="One process, one file, and a queue between them" status="Current" date="12 December 2026"></df-hero>

<df-summary>
  <p>Relay stores every request before it answers, then delivers from that queue. A crash can delay a delivery, never lose it.</p>
</df-summary>

<df-section title="The path of a request">
  <p>The sender gets its answer as soon as the request is stored. Everything after that happens without it.</p>
  <df-diagram title="From sender to receiver">
flowchart LR
  A[Sender] --> B(HTTP server) -->|stores| C[(SQLite)]
  C --> D(Delivery loop) --> E{Answered?}
  E -->|yes| F[Delivered]
  E -.->|no, try later| C
  </df-diagram>
</df-section>

<df-section title="Numbers">
  <df-stats>
    <df-stat value="4" label="Attempts" note="over about an hour"></df-stat>
    <df-stat value="10 s" label="Time limit" note="per attempt"></df-stat>
    <df-stat value="400" label="Deliveries a second" note="on the small server"></df-stat>
  </df-stats>
  <df-callout kind="warning" title="Order isn’t kept">
    <p>A retried delivery can arrive after a newer one. Receivers should compare the timestamp.</p>
  </df-callout>
</df-section>

<df-section title="Where it stands">
  <df-roadmap></df-roadmap>
</df-section>` }, agent)
  await run('doc.create', { projectId: relay.id, title: 'Retry schedule', format: 'md', template: 'decision', body: starter('decision', 'md', 'Retry schedule') })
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
