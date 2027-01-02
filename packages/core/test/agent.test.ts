import { describe, expect, it, vi } from 'vitest'
import { agentActions, agentTools, runTool } from '../../../tests/support/agentTools'
import { GUIDES } from '@devflow/core/agent/guide'
import { docProblems } from '@devflow/core/docs/validate'
import { renderDiagram } from '@devflow/core/docs/diagram'
import { renderDocMarkdown } from '@devflow/core/docs/markdown'
import { liveData } from '@devflow/core/docs/load'
import { handoffBody, handoffPrompt, readHandoff } from '@devflow/core/model/handoff'
import { googleLocationPrompt, locationPrompt } from '@devflow/core/model/locate'
import { TEMPLATES } from '@devflow/core/docs/templates'
import { listRepoActions, decideApproval } from '@devflow/core/actions/repoActions'
import { ctx, db, execute, getTask, project, task } from '../../../tests/support/helpers'
import { erdBlocks } from '@devflow/core/erd/block'
import { seal } from '@devflow/core/databases/vault'

const tools = agentTools({ openPage: () => {} })
const as = (name: string, session: string) => async (tool: string, input: unknown = {}) => {
  const r = await runTool(tools, tool, input, { name, session })
  const text = r.content[0].text
  if ('isError' in r) throw new Error(text)
  try { return JSON.parse(text) } catch { return text }
}
const claude = as('Claude Code', 's1'), codex = as('Codex', 's2')

it('everything a person can do has a tool, and giving permission doesn’t', () => {
  const covered = new Set(tools.flatMap(t => t.covers ?? []))
  expect(agentActions().filter(a => !covered.has(a))).toEqual([])
  expect(listRepoActions().filter(a => !covered.has(a.name))).toEqual([])
  expect(tools.map(t => t.name).filter(n => /approve|allow|grant|decide|sign/.test(n))).toEqual([])
  expect(new Set(tools.map(t => t.name)).size).toBe(tools.length)
})

describe('a session', () => {
  it('plans, works, hands off, and another agent continues', async () => {
    await claude('project_create', { name: 'Dev Flow', repo: 'octo/app' })
    const plan = await claude('roadmap_apply', { projectId: 'df', phases: [{ title: 'Build', milestones: [{ title: 'Core', tasks: [{ ref: 'a', title: 'First', size: 'S' }, { title: 'Second', blockedBy: ['a'] }] }] }] })
    expect(plan.summary).toMatch(/1 phase, 1 milestone, 2 tasks/)
    const o = await codex('overview', { repo: 'git@github.com:Octo/App.git' })
    expect(o.ready.map((t: any) => t.key)).toEqual(['DF-1'])
    expect((await claude('task_start', { id: 'DF-1' })).branch).toBe('df-1-first')
    expect((await codex('task_next', { projectId: 'DF' })).tasks).toEqual([])
    await expect(codex('task_start', { id: 'df-1' })).rejects.toThrow(/Claude Code is already/)
    await claude('task_log', { id: 'DF-1', text: 'Using IndexedDB', kind: 'decision' })
    await claude('task_handoff', { id: 'DF-1', done: 'Schema', next: 'Write the queries', watchOut: 'Safari' })
    const cold = await codex('task_start', { id: 'DF-1' })
    expect(cold.lastHandoff).toMatchObject({ by: 'Claude Code', text: expect.stringContaining('Write the queries') })
    expect(cold.notes.map((n: any) => n.kind)).toEqual(['decision']) // the handoff is said once
    await codex('task_finish', { id: 'DF-1', summary: 'Done and tested' })
    expect((await codex('task_next', { projectId: 'DF' })).tasks[0].key).toBe('DF-2')
    expect((await codex('activity', { limit: 1 }))[0].by).toBe('Codex')
  })
  it('finds the handoffs that are still open, also one for the whole project', async () => {
    const p = await project()
    const a = await task(p.id, 'A'), b = await task(p.id, 'B')
    const body = (next: string) => handoffBody({ done: 'Some', next })
    await claude('task_handoff', { id: 'DF-1', done: 'Some', next: 'old' })
    await claude('note_create', { projectId: 'DF', kind: 'handoff', body: body('old plan') })
    await claude('task_handoff', { id: 'DF-2', done: 'All', next: 'nothing' })
    await new Promise(r => setTimeout(r, 3))
    await claude('task_handoff', { id: 'DF-1', done: 'More', next: 'new', branch: 'df-1-a' })
    await claude('note_create', { projectId: 'DF', kind: 'handoff', body: body('new plan') })
    await execute('task.update', { id: b.id, status: 'Done' })
    const { handedOff } = await codex('overview', { projectId: 'DF' })
    expect(handedOff.map((h: any) => [h.task, readHandoff(h.text).next])).toEqual([[undefined, 'new plan'], [undefined, 'old plan'], ['DF-1', 'new']])
    expect(readHandoff((await db.notes.where('taskId').equals(a.id).toArray()).sort((x, y) => y.id.localeCompare(x.id))[0].body)).toEqual({ done: 'More', next: 'new', branch: 'df-1-a' })
    expect(readHandoff('Just some words')).toEqual({})
    // Done is done: it isn't handed out again, and the older one on the same task doesn't come back in its place.
    await codex('handoff_done', { id: handedOff[0].id })
    await codex('handoff_done', { id: handedOff[2].id })
    expect((await codex('overview', { projectId: 'DF' })).handedOff.map((h: any) => h.id)).toEqual([handedOff[1].id])
    expect((await codex('get', { type: 'task', id: 'DF-1' })).lastHandoff).toBeUndefined()
    await codex('handoff_done', { id: handedOff[2].id, done: false })
    expect((await codex('get', { type: 'task', id: 'DF-1' })).lastHandoff.id).toBe(handedOff[2].id)
    // The prompt to paste names the one handoff it is about, and carries its text.
    for (const h of handedOff) {
      const prompt = handoffPrompt((await db.notes.get(h.id))!, p, h.task ? a : null)
      expect(prompt).toContain(`Handoff id: ${h.id}`)
      expect(prompt).toContain(h.text)
      expect(prompt).toContain(h.task ? 'task_start with id "DF-1"' : 'overview with projectId "DF"')
    }
  })
  it('a copied location leads an agent to the thing it is about', async () => {
    const p = await project()
    const t = await task(p.id, 'A')
    const loose = await execute('note.create', { body: 'Renew the passport' }, { via: 'ui', actor: 'octo' }).then(r => r.result as any)
    for (const [type, record, owner, words] of [['task', t, p, 'DF-1'], ['note', loose, null, 'Unsorted']] as const) {
      const prompt = locationPrompt(type, record, { project: owner })
      expect(prompt).toContain(words)
      const call = JSON.parse(prompt.slice(prompt.lastIndexOf('{')))
      expect(JSON.stringify(await codex('get', call))).toContain(record.id)
    }
  })
  it('a copied Google location names the DevFlow tool that reads it', () => {
    const call = (prompt: string) => JSON.parse(prompt.slice(prompt.lastIndexOf('{')))
    const file = googleLocationPrompt({ kind: 'file', id: 'f1', name: 'Spec', mime: 'application/vnd.google-apps.document', url: 'https://docs.google.com/x' })
    expect(file).toContain('drive_read')
    expect(call(file)).toEqual({ fileId: 'f1' })
    expect(call(googleLocationPrompt({ kind: 'file', id: 'd1', name: 'Box', mime: 'application/vnd.google-apps.folder' }))).toEqual({ folderId: 'd1' })
    const event = googleLocationPrompt({ kind: 'event', id: 'e1', calendarId: 'primary', title: 'Standup', start: '2026-12-17T09:00:00Z', end: '2026-12-17T09:15:00Z' })
    expect(event).toContain('calendar_events')
    expect(call(event)).toMatchObject({ calendarId: 'primary', from: '2026-12-17T09:00:00Z', text: 'Standup' })
    const mail = googleLocationPrompt({ kind: 'mail', threadId: 't1', messageId: 'm2', subject: 'Hello', people: ['Ana <ana@example.com>'] })
    expect(mail).toContain('Thread id: t1')
    expect(call(mail)).toEqual({ id: 'm2' })
  })
  it('accepts keys for ids, explains mistakes, and undoes', async () => {
    const p = await project()
    const a = await task(p.id, 'A')
    const made = await claude('task_create', { projectId: 'DF', parentId: 'DF-1', title: 'Sub' })
    expect(made.result).toEqual({ key: 'DF-2' })
    const sub = (await db.tasks.toArray()).find(t => t.title === 'Sub')!
    expect(sub.parentId).toBe(a.id)
    await claude('undo', { runId: made.runId })
    expect((await getTask(sub.id)).deletedAt).toBeTruthy()
    await expect(claude('task_update', { id: 'DF-99', title: 'x' })).rejects.toThrow('There is no task DF-99.')
    await expect(claude('doc_create', { projectId: 'DF', title: 'x', format: 'md', template: 'plan', body: 'hi' })).rejects.toThrow(/needs these sections: Goal, Scope/)
  })
  it('asks before touching GitHub, and only its own session can follow the answer', async () => {
    ctx.gh.addRepo('octo/app', { files: { a: '1' } })
    await project({ repo: 'octo/app' })
    const pending = claude('repo_write', { changes: [{ action: 'issue.open', input: { projectId: 'DF', title: 'Bug' } }] })
    let a: any
    while (!(a = (await db.approvals.toArray())[0])) await new Promise(r => setTimeout(r, 5))
    expect(ctx.gh.repo('octo/app').issues).toEqual([])
    await expect(codex('approval_wait', { approvalId: a.id })).rejects.toThrow(/another agent/)
    await decideApproval(a.id, 'once')
    expect(await pending).toMatchObject({ status: 'done', results: [{ number: 1 }] })
    await expect(claude('repo_write', { changes: [{ action: 'repo.explode', input: {} }] })).rejects.toThrow(/no repo action/)
  })
})

describe('the guide', () => {
  it('names every block and every template section', () => {
    for (const block of ['[!NOTE]', ':::steps', '::::tabs', ':::tab{title=', ':::accordion{title=', '::::cards', ':::card{title=', '```mermaid', '::roadmap', '::tasks', 'file:<doc id>'])
      expect(GUIDES.docs, block).toContain(block)
    for (const [name, t] of Object.entries(TEMPLATES)) {
      expect(GUIDES.docs).toContain(`\`${name}\``)
      if (t.sections.length) expect(GUIDES.docs).toContain(`| ${t.use} | ${t.sections.map(s => s.title).join(', ')} |`)
    }
  })
  it('tells an agent without the skill how to suggest something better', () => {
    expect(GUIDES.suggestions).toContain('labels: ["suggestion"]')
    expect(GUIDES.suggestions).toContain('Only if `overview` shows a project named DevFlow')
  })
  it('its example renders, and its diagram draws', () => {
    const [, example] = /```md\n([\s\S]*?)\n```/.exec(GUIDES.docs)!
    expect(docProblems({ format: 'md', template: 'blank', body: example })).toEqual([])
    const { html } = renderDocMarkdown(example)
    expect(html).toContain('class="callout callout-info"')
    expect(html).toContain('class="steps"')
    expect(renderDiagram(/flowchart LR[\s\S]*?(?=```)/.exec(GUIDES.docs)![0])).toContain('<svg')
  })
})

describe('drawing docs', () => {
  it('never lets markup through', () => {
    const evil = '# <script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n[x](javascript:alert(3)) ![y](javascript:alert(4))\n\n:::card{title="<b onclick=x>" href="javascript:alert(5)"}\nz\n:::\n\n```mermaid\nflowchart LR\nA["<img src=x onerror=alert(6)>"] --> B\n```\n'
    const { html } = renderDocMarkdown(evil)
    // As text it may say anything; as a tag, an attribute or an address none of it gets through.
    expect(html).not.toMatch(/<script|<img|<b |javascript:/i)
    expect(html.replace(/"[^"]*"/g, '""')).not.toMatch(/<[^>]*\son\w+=/i)
    expect(html).toContain('&lt;script&gt;')
  })
  it('fills the live blocks with the project as it is now', async () => {
    const p = await project()
    await execute('roadmap.apply', { projectId: p.id, phases: [{ title: 'Build', milestones: [{ title: 'Core', tasks: [{ title: 'x', status: 'Done' }, { title: 'y' }] }] }] })
    const { html } = renderDocMarkdown('## Plan\n\n::roadmap\n\n::tasks{show="all"}\n', await liveData(p.id))
    expect(html).toContain('50%')
    expect(html).toContain('DF-2')
  })
  it('draws loops and gives up on what it doesn’t know', () => {
    expect(renderDiagram('graph TD\nA[One] --> B{Two}\nB -->|no| A\nB --> C[(Three)]')).toContain('</svg>')
    expect(renderDiagram('sequenceDiagram\nA->>B: hi')).toBeNull()
    expect(renderDiagram('flowchart LR\nsubgraph x')).toBeNull()
  })
})

describe('ER diagrams', () => {
  const BODY = 'users [color: blue] {\n  id uuid pk // kept\n  mail string\n}\nposts {\n  id uuid pk\n  user_id uuid\n}\nposts.user_id > users.id\n'
  const erds = async (id: string) => erdBlocks((await db.docs.get(id))!.body), body = async (id: string, n = 0) => `${(await erds(id))[n].text}\n`
  const inDoc = (text: string, more = '') => `Before.\n\n\`\`\`erd${more}\n${text.trimEnd()}\n\`\`\`\n\nAfter.\n`
  it('are changed by sending only the difference', async () => {
    const p = await project(), made = await claude('doc_create', { projectId: p.id, title: 'Data', body: inDoc(BODY) })
    expect(made.erd).toMatchObject([{ tables: 2, relations: 1 }])
    const id = made.result.id
    await execute('doc.update', { id, body: inDoc(BODY, ' title="Model" places="users:10,20 posts:400,20"') })
    const read = await claude('erd_read', { id, detail: 'names' })
    expect(read).toBe(`rev ${made.erd[0].rev} (names only)\nusers(2), posts(2)\nposts > users`)
    const r = await claude('erd_edit', { id, rev: made.erd[0].rev, rename: { users: 'people', 'posts.user_id': 'author_id' }, columns: { people: 'mail string unique\nage int null' }, set: 'tags { id int pk }\nposts <> tags' })
    expect(r).toMatchObject({ ok: true, tables: 3, relations: 2 })
    expect(JSON.stringify(r).length).toBeLessThan(160)
    expect(await body(id)).toBe('people [color: blue] {\n  id uuid pk // kept\n  mail string unique\n  age int null\n}\nposts {\n  id uuid pk\n  author_id uuid\n}\n\ntags { id int pk }\nposts.author_id > people.id\nposts <> tags\n')
    expect((await erds(id))[0]).toMatchObject({ title: 'Model', places: { people: [10, 20], posts: [400, 20] } })
    expect((await db.docs.get(id))!.body).toMatch(/^Before\.\n\n[^]*\n\nAfter\.\n$/)
    await expect(claude('erd_edit', { id, rev: made.erd[0].rev, remove: ['tags'] })).rejects.toThrow(/changed since you read it/)
    await claude('erd_edit', { id, rev: r.rev, remove: ['posts <> tags', 'people.age', 'tags'] })
    expect(await body(id)).not.toMatch(/tags|age/)
    for (const bad of [{ remove: ['nobody'] }, { rename: { people: 'posts' } }, { set: 'a {' }, { columns: { people: 'x }' } }]) await expect(claude('erd_edit', { id, ...bad })).rejects.toThrow(/Nothing was changed/)
    const before = await body(id), last = await claude('erd_edit', { id, set: 'extra { id int pk }' })
    await claude('undo', { runId: last.runId })
    expect(await body(id)).toBe(before)
    expect((await claude('get', { type: 'doc', id })).body).not.toContain('places')
    expect(await claude('erd_read', { id, sql: 'sqlite' })).toContain('CREATE TABLE "people"')
  })
  it('stay small however large the diagram is', async () => {
    const big = Array.from({ length: 200 }, (_, n) => `table_${n} {\n${Array.from({ length: 15 }, (_, c) => `  column_${c} ${c ? 'string' : 'uuid pk'}\n`).join('')}}`).join('\n') + Array.from({ length: 199 }, (_, n) => `\ntable_${n + 1}.column_1 > table_${n}.column_0`).join('')
    const { result: { id } } = await claude('doc_create', { title: 'Big', body: inDoc(big) })
    for (const answer of [await claude('get', { type: 'doc', id }), await claude('erd_read', { id })]) expect(JSON.stringify(answer).length).toBeLessThan(big.length / 6)
    expect((await claude('erd_read', { id, tables: ['table_7'] })).length).toBeLessThan(500)
    expect(JSON.stringify(await claude('erd_edit', { id, columns: { table_7: 'more int' } })).length).toBeLessThan(160)
  })
  it('are read with the doc, and keep their places when the doc is sent back', async () => {
    const { result: { id } } = await claude('doc_create', { title: 'Data', body: inDoc(BODY) })
    await execute('doc.update', { id, body: inDoc(BODY, ' places="users:10,20 posts:400,20"') })
    const seen = (await claude('get', { type: 'doc', id })).body as string
    expect(seen).toContain('users [color: blue] {')
    expect(seen).toMatch(/```erd rev="\w+"\n/)
    // Sent back with the words around it and one column changed, and once more without its mark.
    await claude('doc_update', { id, body: seen.replace('Before.', 'Now.').replace('mail string', 'email string') })
    expect((await db.docs.get(id))!.body).toContain('Now.')
    expect((await db.docs.get(id))!.body).not.toContain('rev=')
    expect((await erds(id))[0]).toMatchObject({ places: { users: [10, 20], posts: [400, 20] } })
    expect(await body(id)).toContain('email string')
    await claude('doc_update', { id, body: inDoc(BODY) })
    expect((await erds(id))[0].places).toEqual({ users: [10, 20], posts: [400, 20] })
    await expect(claude('doc_update', { id, body: seen })).resolves.toBeTruthy() // the same text as it is now
    await claude('erd_edit', { id, columns: { users: 'x int' } })
    await expect(claude('doc_update', { id, body: seen })).rejects.toThrow(/changed since you read it/)
    const bad = await claude('doc_update', { id, body: inDoc('users {\n  id int\n}\nusers >') })
    expect(bad.erd[0].problems[0]).toMatch(/^line 4/)
  })
  it('are never lost by sending back the outline of a large one, and can be several in a doc', async () => {
    const big = Array.from({ length: 200 }, (_, n) => `table_${n} {\n  id uuid pk\n  words string\n}`).join('\n')
    const { result: { id } } = await claude('doc_create', { title: 'Big', body: inDoc(big) })
    const seen = (await claude('get', { type: 'doc', id })).body as string
    expect(seen).toContain('outline=')
    await claude('doc_update', { id, body: seen.replace('After.', 'Later.') })
    expect(await body(id)).toBe(`${big}\n`)
    expect((await db.docs.get(id))!.body).toContain('Later.')
    await claude('erd_edit', { id, diagram: 2, set: 'solo { id int pk }' })
    expect(await body(id, 1)).toBe('solo { id int pk }\n')
    await expect(claude('erd_read', { id })).rejects.toThrow(/diagram: 1 .*2 \(solo\)/)
    expect(await claude('erd_read', { id, diagram: 2 })).toContain('solo { id int pk }')
    const { result: plain } = await claude('doc_create', { title: 'Words', body: 'Only words.\n' })
    await expect(claude('erd_read', { id: plain.id })).rejects.toThrow(/has no ER diagram/)
    await claude('erd_edit', { id: plain.id, set: 'first { id int pk }' })
    expect((await db.docs.get(plain.id))!.body).toBe('Only words.\n\n```erd\nfirst { id int pk }\n```\n')
  })
  it('come from a database without its address or password', async () => {
    const asked: any[] = [], server = { id: 'S', name: 'Shop', engine: 'postgres', host: 'db.secret.example', port: 5432, user: 'root', password: 'hunter2', database: '', source: 'manual', createdAt: '' }
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ devflow_db_servers: [server, { ...server, name: 'Cache', engine: 'redis' }] }) } } })
    const table = (name: string) => ({ schema: 'public', name, comment: '', columns: [{ name: 'id', type: 'integer', nullable: false, primary: true }], foreignKeys: [], uniques: [] })
    const mine = agentTools({ openPage: () => {}, db: async r => { asked.push(r); if (r.database === 'down') throw new Error('no route to db.secret.example as root'); return r.op === 'databases' ? { databases: [{ name: 'shop' }, { name: 'sys', system: true }] } : { tables: [table('a'), table('b')] } } })
    const call = async (input: unknown) => (await runTool(mine, 'erd_import', input, { name: 'x', session: 's' })).content[0].text
    const answers = [await call({}), await call({ connection: 'shop' }), await call({ connection: 'Shop', database: 'shop', tables: ['a'] }), await call({ connection: 'Shop', database: 'down' }), await call({ connection: 'Cache' })]
    expect(answers.map(a => a.slice(0, 60)).slice(0, 2)).toEqual(['{"connections":[{"name":"Shop","engine":"postgres"}]}', '{"databases":["shop"]}'])
    expect(answers.join()).not.toMatch(/hunter2|secret|root/)
    // Kept encrypted: the key comes from the helper, and only the helper is given the password.
    const raw = btoa('k'.repeat(32)), key = await crypto.subtle.importKey('raw', new TextEncoder().encode('k'.repeat(32)), 'AES-GCM', false, ['encrypt'])
    const stored = [{ ...server, password: '', sealed: await seal(key, 'S', 'hunter2') }]
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ devflow_db_servers: stored }) } } })
    const locked = agentTools({ openPage: () => {}, db: async r => { asked.push(r); return r.op === 'secretKey' ? { key: raw } : { databases: [] } } })
    const sealedAnswer = (await runTool(locked, 'erd_import', { connection: 'Shop' }, { name: 'x', session: 's' })).content[0].text
    expect(asked.at(-1).server.password).toBe('hunter2')
    expect(sealedAnswer).not.toMatch(/hunter2|kkkk|a2tr/)
    asked.length -= 2
    const { id } = JSON.parse(answers[2])
    expect(await db.docs.get(id)).toMatchObject({ format: 'md', body: '```erd\na {\n  id integer pk\n}\n```\n' })
    await call({ connection: 'Shop', database: 'shop', id })
    expect(await body(id)).toContain('b {')
    expect(new Set(asked.map(r => r.op))).toEqual(new Set(['databases', 'schema']))
    vi.unstubAllGlobals()
  })
})
