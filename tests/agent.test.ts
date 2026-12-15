import { describe, expect, it } from 'vitest'
import { agentActions, agentTools, runTool } from '../src/core/agent/tools'
import { GUIDES } from '../src/core/agent/guide'
import { BLOCKS } from '../src/core/docs/format'
import { docProblems } from '../src/core/docs/validate'
import { renderDiagram } from '../src/core/docs/diagram'
import { renderHtmlDoc } from '../src/core/docs/render'
import { exportHtmlDoc } from '../src/core/docs/load'
import { TEMPLATES } from '../src/core/docs/templates'
import { listRepoActions, decideApproval } from '../src/core/actions/repoActions'
import { ctx, db, execute, getTask, project, task } from './helpers'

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
    expect(cold.notes.map((n: any) => n.kind)).toEqual(['decision', 'handoff'])
    await codex('task_finish', { id: 'DF-1', summary: 'Done and tested' })
    expect((await codex('task_next', { projectId: 'DF' })).tasks[0].key).toBe('DF-2')
    expect((await codex('activity', { limit: 1 }))[0].by).toBe('Codex')
  })
  it('accepts keys for ids, explains mistakes, and undoes', async () => {
    const p = await project()
    const a = await task(p.id, 'A')
    const made = await claude('task_create', { projectId: 'DF', parentId: 'DF-1', title: 'Sub' })
    expect(made.result).toMatchObject({ key: 'DF-2', parentId: a.id })
    await claude('undo', { runId: made.runId })
    expect((await getTask(made.result.id)).deletedAt).toBeTruthy()
    await expect(claude('task_update', { id: 'DF-99', title: 'x' })).rejects.toThrow('There is no task DF-99.')
    await expect(claude('doc_create', { projectId: 'DF', title: 'x', format: 'html', template: 'plan', body: '<div>hi</div>' })).rejects.toThrow(/<div> isn’t allowed[\s\S]*needs these sections: Goal, Scope/)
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
    for (const tag of Object.keys(BLOCKS)) expect(GUIDES.docs, tag).toContain(`\`${tag}\``)
    for (const [name, t] of Object.entries(TEMPLATES)) {
      expect(GUIDES.docs).toContain(`\`${name}\``)
      if (t.sections.length) expect(GUIDES.docs).toContain(`| ${t.use} | ${t.sections.map(s => s.title).join(', ')} |`)
    }
  })
  it('its example is a valid start of a doc, and its diagram draws', () => {
    const [html] = /<df-hero title[\s\S]*?(?=```)/.exec(GUIDES.docs)!
    expect(docProblems({ format: 'html', template: 'blank', body: html })).toEqual([])
    expect(renderDiagram(/flowchart LR[\s\S]*?(?=```)/.exec(GUIDES.docs)![0])).toContain('<svg')
  })
})

describe('drawing docs', () => {
  it('never lets markup through', () => {
    const evil = '<df-hero title="&lt;script&gt;alert(1)&lt;/script&gt;" onclick="x"></df-hero><script>alert(2)</script><df-section title="a"><a href="javascript:alert(3)">x</a><df-code>&lt;img src=x onerror=alert(4)&gt;</df-code><df-diagram>flowchart LR\nA["<img src=x onerror=alert(5)>"] --> B</df-diagram></df-section>'
    const html = renderHtmlDoc(evil, null)
    expect(html).not.toMatch(/<script|<img|javascript:|onclick/i)
    expect(html).toContain('&lt;script&gt;')
  })
  it('exports one file with the roadmap as it is now', async () => {
    const p = await project()
    await execute('roadmap.apply', { projectId: p.id, phases: [{ title: 'Build', milestones: [{ title: 'Core', tasks: [{ title: 'x', status: 'Done' }, { title: 'y' }] }] }] })
    const d = (await execute('doc.create', { projectId: p.id, title: 'Plan', format: 'html', body: '<df-hero title="Plan"></df-hero><df-section title="R"><df-roadmap></df-roadmap><df-tasks/></df-section>' })).result
    const html = await exportHtmlDoc(d.id)
    expect(html).toMatch(/^<!doctype html>/)
    expect(html).toContain('50%')
    expect(html).toContain('DF-2')
    expect(html).not.toContain('<script')
  })
  it('draws loops and gives up on what it doesn’t know', () => {
    expect(renderDiagram('graph TD\nA[One] --> B{Two}\nB -->|no| A\nB --> C[(Three)]')).toContain('</svg>')
    expect(renderDiagram('sequenceDiagram\nA->>B: hi')).toBeNull()
    expect(renderDiagram('flowchart LR\nsubgraph x')).toBeNull()
  })
})
