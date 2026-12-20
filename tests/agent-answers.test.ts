import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentTools, runTool, toolList } from '../src/core/agent/tools'
import { sheetAnswer } from '../src/core/agent/sheet'
import { setLocal } from '../src/core/session'
import './helpers'

vi.mock('../src/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))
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
    expect(JSON.parse(made).result).toMatchObject({ title: 'Short', id: expect.any(String) })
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
