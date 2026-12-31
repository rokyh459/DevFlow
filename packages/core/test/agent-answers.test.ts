import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentTools, runTool, toolList } from '../../../tests/support/agentTools'
import { answerText, byFolder, cleanLog, compact, isMade } from '@devflow/core/agent/compact'
import { sheetAnswer } from '@devflow/core/agent/sheet'
import { setLocal } from '@devflow/core/session'
import { db, project, task } from '../../../tests/support/helpers'

vi.mock('@devflow/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))
const tools = agentTools({ openPage: () => {} })
const raw = async (tool: string, input: unknown = {}) => (await runTool(tools, tool, input, { name: 'Claude Code', session: 's1' })).content[0].text
afterEach(() => vi.unstubAllGlobals())

const log = {
  sheet: 'Today', sheets: ['Today', 'Blank'], firstRow: 1, firstColumn: 'A',
  rows: [[], ['Date'], ['Name', 'Project', 'Done', 'Task'], ['', '', ''], ['Shohan', '', 'NO'], [], ['Sami', '', 'NO', '', ''], ['', '', 'YES'], [], ['Ayub', 'Web'], ['a'], ['b']],
  merged: ['A1:P1', 'A7:A9', 'B7:B9', 'A10:A12'], formulas: { B5: '=X1', C8: '=X2' },
}

describe('Cells for an agent', () => {
  it('leaves out empty rows and ends, and keeps the row numbers', () => {
    expect(sheetAnswer(log).rows).toEqual({ 2: ['Date'], 3: ['Name', 'Project', 'Done', 'Task'], 5: ['Shohan', '', 'NO'], 7: ['Sami', '', 'NO'], 8: ['', '', 'YES'], 10: ['Ayub', 'Web'], 11: ['a'], 12: ['b'] })
    expect(sheetAnswer(log)).not.toHaveProperty('merged')
  })
  it('finds one person’s block with the headings', () => {
    expect(sheetAnswer(log, 'sami')).toEqual({
      sheet: 'Today', sheets: ['Today', 'Blank'],
      headings: { 2: ['Date'], 3: ['Name', 'Project', 'Done', 'Task'], 5: ['Shohan', '', 'NO'] },
      rows: { 7: ['Sami', '', 'NO'], 8: ['', '', 'YES'] }, formulas: { C8: '=X2' }, merged: 'A7:A9 B7:B9',
    })
    expect(sheetAnswer(log, 'nobody')).toMatchObject({ rows: {}, note: expect.stringContaining('nobody') })
  })
  it('counts merged blocks from the first column that was read', () => {
    const part = { sheet: 'S', firstRow: 5, firstColumn: 'C', rows: [['Sami'], ['x'], ['y']], merged: ['C5:C6'] }
    expect(sheetAnswer(part, 'Sami', true)).toEqual({ sheet: 'S', firstColumn: 'C', headings: { 7: ['y'] }, rows: { 5: ['Sami'], 6: ['x'] }, merged: 'C5:C6' })
  })
  it('reads all of the first sheet of a Google Sheet to find something', async () => {
    await setLocal('devflow_google', { email: 'ana@example.com', name: null, picture: null, services: ['docs'], agents: {} })
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const path = decodeURIComponent(new URL(url).pathname); asked.push(path)
      return new Response(JSON.stringify(path.includes('/values/') ? { range: "'It''s'!A1:Z900", values: [['Name'], [], ['Sami', 3]] } : { properties: { title: 'x' }, sheets: [{ properties: { sheetId: 0, title: "It's", gridProperties: { rowCount: 900, columnCount: 26 } } }] }))
    })
    expect(JSON.parse(await raw('sheets_read', { spreadsheetId: 's', find: 'Sami' }))).toEqual({ sheet: "It's", sheets: ["It's"], headings: { 1: ['Name'] }, rows: { 3: ['Sami', '3'] } })
    expect(asked.at(-1)).toBe("/v4/spreadsheets/s/values/'It''s'")
  })
})

describe('What an agent carries along', () => {
  it('lists one small tool for each kind of Google change; the old one still answers', async () => {
    const list = toolList(tools) as { name: string }[]
    const size = (name: string) => JSON.stringify(list.find(t => t.name === name)).length
    expect(list.map(t => t.name)).not.toContain('google_write')
    expect(list.every(t => !('hidden' in t))).toBe(true)
    for (const name of ['calendar_write', 'gmail_write', 'drive_write', 'docs_write', 'sheets_write', 'slides_write']) expect(size(name)).toBeLessThan(5000)
    expect(await raw('google_write', { changes: [{ action: 'x.y', input: {} }] })).toContain('no Google action')
    expect(await raw('sheets_write', { changes: [{ action: 'gmail.send', input: {} }] })).toContain('no Google action “gmail.send” here')
  })
  it('answers without whitespace, and without the long text it was just sent', async () => {
    const body = 'A long note. '.repeat(60)
    const made = await raw('note_create', { title: 'Short', body })
    expect(made).not.toContain('\n')
    expect(JSON.parse(made).result).toEqual({ id: expect.any(String) })
    expect(made).not.toContain(body.slice(0, 50))
    expect(await raw('get', { type: 'note', id: JSON.parse(made).result.id })).toContain(body.slice(0, 50))
  })
  it('gives a long file in parts', async () => {
    await setLocal('devflow_google', { email: 'ana@example.com', name: null, picture: null, services: ['docs'], agents: {} })
    const all = 'x'.repeat(30_000) + 'THE END'
    vi.stubGlobal('fetch', async (url: string) => new Response(new URL(url).searchParams.get('alt') ? all : JSON.stringify({ id: 'f', name: 'a.txt', mimeType: 'text/plain' })))
    const first = await raw('drive_read', { fileId: 'f' })
    expect(first).toContain('offset: 30000 gives the next part')
    expect(first).not.toContain('THE END')
    expect(await raw('drive_read', { fileId: 'f', offset: 30_000 })).toBe('THE END')
  })
})

describe('Few words', () => {
  const as = (tool: string, input: unknown = {}) => raw(tool, input).then(t => JSON.parse(t))
  it('say the names of a list’s fields once, and lose nothing', () => {
    const list = Array.from({ length: 4 }, (_, n) => ({ key: `DF-${n}`, title: 'Something', ...(n === 1 ? { late: true } : {}) }))
    const t = (compact({ list }) as { list: { cols: string[]; rows: unknown[][] } }).list
    expect(t.cols).toEqual(['key', 'title', 'late'])
    expect(t.rows.map((r: unknown[]) => Object.fromEntries(t.cols.flatMap((c: string, i: number) => (r[i] == null ? [] : [[c, r[i]]]))))).toEqual(list)
    expect(compact(list.slice(0, 2))).toEqual(list.slice(0, 2))
  })
  it('keep false, 0, an empty list asked for, and what a person wrote', () => {
    expect(answerText({ issues: [], n: 0, on: false, none: null, at: '2026-12-22T11:59:25.592Z', body: '2026-12-22T11:59:25.592Z', in: { a: [], b: 0 } }))
      .toBe('{"issues":[],"n":0,"on":false,"at":"2026-12-22T11:59Z","body":"2026-12-22T11:59:25.592Z","in":{"b":0}}')
    expect(byFolder(['a.md', 'src/x.ts', 'src/y.ts'])).toEqual({ '.': ['a.md'], src: ['x.ts', 'y.ts'] })
    expect(cleanLog('2026-12-22T11:59:25.5921234Z \u001b[31mError\u001b[0m: x\n2026-12-22T11:59:26.0Z   at y')).toBe('Error: x\n  at y')
    expect(['package-lock.json', 'web/yarn.lock', 'dist-extension/assets/a.js', 'x.min.js', 'src/dist.ts', 'src/lock.ts', 'distance/a.ts'].map(isMade)).toEqual([true, true, true, true, false, false, false])
  })
  it('answer a change with what is new, not the text that was there', async () => {
    const p = await project(), long = 'Words. '.repeat(100)
    await task(p.id, 'A')
    await as('task_update', { id: 'DF-1', description: long })
    const r = await as('task_update', { id: 'DF-1', priority: 'High' })
    expect(r).toEqual({ ok: true, runId: expect.any(String) })
    expect(await as('task_update', { id: 'DF-1', status: 'Done' })).toMatchObject({ ok: true, summary: expect.stringContaining('Done') })
    expect((await as('get', { type: 'task', id: 'DF-1' })).task.description).toContain(long.trim())
  })
  it('take a key wherever the lists now give one', async () => {
    const p = await project(), a = await task(p.id, 'A'), b = await task(p.id, 'B')
    expect((await as('tasks', { projectId: 'DF' })).tasks).toEqual([{ key: 'DF-1', title: 'A', status: 'Todo' }, { key: 'DF-2', title: 'B', status: 'Todo' }])
    await as('reorder', { type: 'task', ids: ['DF-2', 'DF-1'] })
    expect((await db.tasks.get(b.id))!.order).toBe(1)
    let page = ''
    await runTool(agentTools({ openPage: x => { page = x } }), 'open_page', { page: 'projects/DF/tasks?task=DF-1' }, { name: 'x', session: 's' })
    expect(page).toBe(`projects/${p.id}/tasks?task=${a.id}`)
    await as('notifications_settings', { muteProject: { id: 'DF', muted: true } })
    expect(JSON.stringify(await as('notifications', { settings: true }))).toContain(p.id)
    await as('trash', { type: 'project', id: 'DF' })
    await as('restore', { type: 'project', id: 'DF' })
    expect((await as('overview')).projects).toMatchObject([{ key: 'DF', openTasks: 2 }])
  })
  it('list what there is without words to look for', async () => {
    await project()
    await as('note_create', { projectId: 'DF', title: 'One', body: 'x' })
    expect(await as('search', { types: ['note'] })).toMatchObject([{ type: 'note', title: 'One', project: 'DF' }])
  })
  it('link and unlink with one tool, and the older ones still answer', async () => {
    const p = await project(), a = await task(p.id, 'A'), ref = { kind: 'mail', id: 't1', title: 'Hello' }, link = { kind: 'issue', repo: 'octo/app', ref: '3' }
    const now = async () => { const t = (await db.tasks.get(a.id))!; return [t.google.length, t.links.length] }
    await as('google_link', { type: 'task', id: 'DF-1', ref }); await as('task_link', { id: 'DF-1', link })
    expect(await now()).toEqual([1, 1])
    await as('google_link', { type: 'task', id: 'DF-1', ref, remove: true }); await as('task_link', { id: 'DF-1', link, remove: true })
    expect(await now()).toEqual([0, 0])
    await as('task_google_link', { id: 'DF-1', ref }); await as('task_link', { id: 'DF-1', link }); await as('task_unlink', { id: 'DF-1', link })
    expect(await now()).toEqual([1, 0])
    await as('google_link', { type: 'project', id: 'DF', ref })
    expect((await db.projects.get(p.id))!.google).toHaveLength(1)
    expect((toolList(tools) as { name: string }[]).map(t => t.name)).not.toContain('task_google_link')
  })
})
