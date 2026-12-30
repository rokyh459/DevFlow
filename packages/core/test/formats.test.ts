import JSZip from 'jszip'
import { expect, test } from 'vitest'
import { toPlain, type Block } from '@devflow/core/export/blocks'
import { toDocx } from '@devflow/core/export/docx'
import { eventsFile, mboxPart } from '@devflow/core/export/google'
import { folderFiles, projectFiles, recordFiles } from '@devflow/core/export/records'
import { tableFile, toMarkdownTable, toXlsx } from '@devflow/core/export/table'
import { savedAs, savedFormats, savedName } from '@devflow/core/google/save'
import { execute } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import '../../../tests/support/helpers'

const run = async (name: string, input: unknown) => (await execute(name, input, { via: 'ui', actor: 'octo', session: null } as never)).result as any
const G = 'application/vnd.google-apps.'
const t = (text: string, look = {}) => [{ text, ...look }]
const BLOCKS: Block[] = [
  { is: 'heading', level: 1, runs: t('Plan & <goal>') },
  { is: 'text', runs: [{ text: 'Go ' }, { text: 'now', bold: true }, { text: ' to ' }, { text: 'the site', href: 'https://example.com/?a=1&b=2' }], indent: 0 },
  { is: 'item', runs: t('First'), indent: 0, mark: 'number', list: 1, n: 1 }, { is: 'item', runs: t('Second'), indent: 0, mark: 'number', list: 1, n: 2 },
  { is: 'item', runs: t('Buy'), indent: 0, mark: 'done', list: 2, n: 1 },
  { is: 'code', text: 'a < b\n  c', indent: 0 },
  { is: 'table', head: true, rows: [[t('Key'), t('Value')], [t('x'), t('1')]] },
  { is: 'page' }, { is: 'heading', level: 1, runs: t('Next') },
]

test('Word: a file Word opens, with the text escaped, the links and lists in it', async () => {
  const zip = await JSZip.loadAsync(await toDocx(BLOCKS, 'Plan'))
  expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']))
  const doc = await zip.file('word/document.xml')!.async('string'), rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  expect(doc).toContain('Plan &amp; &lt;goal&gt;'); expect(doc).toContain('a &lt; b'); expect(doc).toContain('<w:tbl>'); expect(doc).toContain('w:type="page"'); expect(doc).toContain('<w:b/>')
  expect(rels).toContain('https://example.com/?a=1&amp;b=2')
  // Every tag that opens closes again.
  const open: string[] = []
  for (const [, end, name, own] of doc.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) { if (end) expect(open.pop()).toBe(name); else if (!own) open.push(name) }
  expect(open).toEqual([])
})

test('plain text reads without its marks', () => {
  const text = toPlain(BLOCKS)
  for (const s of ['Plan & <goal>', '1. First', '2. Second', '    a < b\n      c', '[x] Buy']) expect(text).toContain(s)
  expect(text).toContain('https://example.com/?a=1&b=2'); expect(text).not.toContain('**')
})

test('Excel: words, numbers and dates come back out; nothing runs as a formula', async () => {
  const rows = [['Name', 'Count', 'When'], ['=1+1 & <b>', 3, new Date('2026-01-02T10:00:00Z')], ['', null, undefined]]
  const bytes = await toXlsx(rows, 'A/very:long*name that is far over thirty-one letters')
  const zip = await JSZip.loadAsync(bytes), sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string'), book = await zip.file('xl/workbook.xml')!.async('string')
  const name = /<sheet name="([^"]*)"/.exec(book)![1]
  expect(name.length).toBeLessThanOrEqual(31); expect(name).not.toMatch(/[\\/?*[\]:]/)
  expect(sheet).toContain('=1+1 &amp; &lt;b&gt;'); expect(sheet).toContain('<v>3</v>'); expect(sheet).not.toContain('<f>')
})

test('one table in every format', async () => {
  const rows = [['Name', 'Note'], ['Ana', 'a|b\nc']], say = async (as: 'csv' | 'json' | 'md') => String(await tableFile('People', rows, as).read())
  expect(['xlsx', 'csv', 'json', 'md'].map(as => tableFile('People', rows, as as 'csv').path)).toEqual(['People.xlsx', 'People.csv', 'People.json', 'People.md'])
  expect(JSON.parse(await say('json'))).toEqual([{ Name: 'Ana', Note: 'a|b\nc' }]); expect(await say('csv')).toContain('Ana,"a|b\nc"')
  expect(toMarkdownTable(rows).split('\n').filter(l => l.startsWith('|'))).toHaveLength(3); expect(await say('md')).toContain('a\\|b')
})

test('several in one file, as data, and snippets as their code or as Markdown', async () => {
  const a = await run('note.create', { body: 'One', title: 'A' }), b = await run('note.create', { body: 'Two', title: 'B' })
  const items = (await db.notes.bulkGet([a.id, b.id])) as any
  const [one] = await recordFiles({ type: 'note', items }, 'md+', 'Notes today')
  expect(one.path).toBe('Notes today.md'); expect(String(await one.read())).toMatch(/# A\n\nOne\n\n---\n\n# B\n\nTwo\n/)
  const [data] = await recordFiles({ type: 'note', items }, 'json', 'Notes today')
  expect(data.path).toBe('Notes today.json'); expect(JSON.parse(String(await data.read())).map((n: any) => [n.type, n.title, n.body])).toEqual([['note', 'A', 'One'], ['note', 'B', 'Two']])
  expect((await recordFiles({ type: 'note', items }, 'docx')).map(f => f.path)).toEqual(['A.docx', 'B.docx'])
  const s = await run('snippet.create', { title: 'Deploy', language: 'bash', body: 'ls' }), snippet = { type: 'snippet' as const, items: [(await db.snippets.get(s.id))!] }
  expect(String(await (await recordFiles(snippet, 'code'))[0].read())).toBe('ls')
  expect(String(await (await recordFiles(snippet, 'md'))[0].read())).toContain('```bash\nls\n```')
})

test('a project and a folder with texts and tables in the format asked for', async () => {
  const p = await run('project.create', { name: 'Relay', goal: 'x' }); await run('task.create', { projectId: p.id, title: 'Ship' })
  const f = await run('folder.create', { projectId: p.id, name: 'Design' }); await run('doc.create', { projectId: p.id, folderId: f.id, title: 'Spec', format: 'md', template: 'blank', body: 'x' })
  const paths = (await projectFiles([p.id], ['tasks', 'docs'], 'docx', 'xlsx')).map(x => x.path)
  expect(paths).toEqual(expect.arrayContaining(['Tasks.xlsx', 'Docs/Design/Spec.docx'])); expect(paths.some(x => x.endsWith('.md') || x.endsWith('.csv'))).toBe(false)
  expect((await folderFiles((await db.folders.get(f.id))!, 'txt')).map(x => x.path)).toEqual(['Spec.txt'])
})

test('Google’s files: what each kind can be saved as, and a family for a mix', () => {
  expect(savedFormats(`${G}document`)).toEqual(expect.arrayContaining(['docx', 'pdf', 'md', 'txt', 'odt'])); expect(savedFormats('image/png')).toEqual([])
  expect(savedName({ name: 'Plan', mimeType: `${G}document` } as never)).toBe('Plan.docx')
  const mix = (as: string) => [`${G}document`, `${G}spreadsheet`, `${G}presentation`].map(m => savedAs(m, as)!.ext)
  expect([mix('office'), mix('pdf'), mix('open'), mix('text')]).toEqual([['docx', 'xlsx', 'pptx'], ['pdf', 'pdf', 'pdf'], ['odt', 'ods', 'odp'], ['md', 'csv', 'txt']])
  expect(savedAs('image/png', 'pdf')).toBeNull()
})

test('mail in one mailbox file: a line that starts a message is told from one that says “From ”', () => {
  const part = new TextDecoder().decode(mboxPart(new TextEncoder().encode('Subject: x\r\n\r\nFrom here\r\n>From there\r\n'), Date.parse('2026-01-02T03:04:05Z')))
  expect(part).toMatch(/^From \S+ \w{3} \w{3} +\d+ \d\d:\d\d:\d\d 2026\r?\n/); expect(part.match(/^From /gm)).toHaveLength(1)
  expect(part).toContain('>From here'); expect(part).toContain('>>From there'); expect(part).toMatch(/\n\r?\n$/)
})

test('events as a calendar or a table', async () => {
  const events = [{ id: 'e', summary: 'Dentist', location: 'Rua 1', start: { date: '2026-01-01' }, end: { date: '2026-01-02' } }] as never
  const ics = eventsFile(events, 'My/dates'), csv = eventsFile(events, 'My dates', 'csv')
  expect(ics.path).toBe('My-dates.ics'); expect(String(await ics.read())).toContain('SUMMARY:Dentist')
  expect(csv.path).toBe('My dates.csv'); expect(String(await csv.read())).toContain('Dentist')
})
