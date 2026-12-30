import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import JSZip from 'jszip'
import { FakeGoogle } from '../support/fakeGoogle'
import { expect, test } from '../support/fixtures'

/** One thing gives a file, several a .zip, from the menus, the selection bar and Settings. */

const shot = async (app: Page, name: string) => { if (process.env.DOWNLOAD_SHOTS) await app.screenshot({ path: `${process.env.DOWNLOAD_SHOTS}/${name}.png`, animations: 'disabled' }) }
async function saved(app: Page, press: () => Promise<unknown>) {
  const [d] = await Promise.all([app.waitForEvent('download'), press()])
  const bytes = await readFile(await d.path())
  return { name: d.suggestedFilename(), bytes, text: () => bytes.toString('utf8'), files: async () => Object.keys((await JSZip.loadAsync(bytes)).files).filter(f => !f.endsWith('/')).sort() }
}
/** Presses what opens the formats and picks one; `row` goes through “Download” in the menu of a row first. */
const format = (app: Page, name: string | RegExp, press: () => Promise<unknown>, row = false) => saved(app, async () => {
  await press()
  if (row) await app.getByRole('menuitem', { name: 'Download' }).click()
  await app.getByRole('menuitem', { name }).first().click()
})
const dock = (app: Page) => app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Download' }).click()
const tick = (app: Page, card: string) => app.locator(card).first().getByRole('checkbox', { name: 'Select' })
async function note(app: Page, text: string) {
  const box = app.locator('.note-rich [aria-label="Note"]')
  await box.click(); await app.keyboard.type(text); await app.keyboard.press('ControlOrMeta+Enter')
  await expect(box).toHaveText('')
}

test('a note, several notes, and everything from Settings', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await note(app, 'Call the bank'); await note(app, 'Buy paint')
  await app.getByRole('button', { name: 'Note actions' }).first().click()
  await shot(app, 'menu')
  await app.getByRole('menuitem', { name: 'Download' }).click()
  await shot(app, 'menu-formats')
  const one = await saved(app, () => app.getByRole('menuitem', { name: 'Markdown' }).click())
  expect([one.name, one.text()]).toEqual(['Buy paint.md', 'Buy paint\n'])
  await expect(app.locator('.toast')).toContainText('Downloaded Buy paint.md')

  await tick(app, '.item-card.note').click()
  await app.getByRole('button', { name: /^Select all/ }).click()
  await shot(app, 'dock')
  const two = await format(app, 'Markdown', () => dock(app))
  expect(two.name).toMatch(/^Notes \d{4}-\d\d-\d\d\.zip$/)
  expect(await two.files()).toEqual(['Buy paint.md', 'Call the bank.md'])

  await app.evaluate(() => { location.hash = '#/settings/data' })
  await app.getByRole('button', { name: 'Download…' }).click()
  await shot(app, 'chooser')
  const all = await saved(app, () => app.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click())
  expect(await all.files()).toEqual(['Notes/Buy paint.md', 'Notes/Call the bank.md'])
})

const table = (app: Page, name: string, rows: object[]) => app.evaluate(([name, rows]) => new Promise<void>(ok => {
  const r = indexedDB.open('devflow-v3')
  r.onsuccess = () => { const t = r.result.transaction(name as string, 'readwrite'); for (const x of rows as object[]) t.objectStore(name as string).put(x); t.oncomplete = () => { r.result.close(); ok() } }
}), [name, rows] as const)
const go = (app: Page, to: string) => app.evaluate(to => { location.hash = to }, to)
const at = new Date().toISOString(), base = { createdAt: at, updatedAt: at, createdBy: null, updatedBy: null, via: 'ui', deletedAt: null, order: 0 }
const project = { ...base, id: 'P1', name: 'Relay', key: 'REL', goal: 'It works.', description: '', status: 'Active', customStatus: null, color: null, repo: null as string | null, repoSince: null, targetDate: null, automation: false, google: [] }
const task = (n: number, title: string) => ({ ...base, id: `T${n}`, number: n, aliases: [], title, description: '', status: 'Todo', customStatus: null, priority: 'None', size: null, labels: [], projectId: 'P1', milestoneId: null, parentId: null, blockedBy: [], acceptance: [], startDate: null, dueDate: null, dueTime: null, links: [], google: [], claim: null, sourceUrl: null, completedAt: null, applied: [] })

test('several tasks, a folder, the whole project, and its code on GitHub', async ({ app, github }) => {
  github.addRepo('octo/relay', { files: { 'README.md': '# Relay', 'src/a.ts': 'export const a = 1', 'src/lib/b.ts': 'export const b = 2' } })
  await table(app, 'projects', [{ ...project, repo: 'octo/relay' }])
  await table(app, 'tasks', [task(1, 'Ship it'), task(2, 'Tell people')])
  await table(app, 'folders', [{ ...base, id: 'F1', projectId: 'P1', parentId: null, name: 'Design' }])
  await table(app, 'docs', [{ ...base, id: 'D1', projectId: 'P1', folderId: 'F1', title: 'Spec', template: 'blank', format: 'md', file: null, body: 'The spec' }])
  await app.reload()
  await go(app, 'projects/P1/tasks')
  await tick(app, '[data-testid="task-row"]').click()
  await app.getByRole('button', { name: /^Select all/ }).click()
  await shot(app, 'dock-tasks')
  await app.setViewportSize({ width: 390, height: 800 }); await app.waitForTimeout(400)
  await shot(app, 'dock-tasks-narrow')
  const box = await app.locator('.dt-dock').boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  const clear = await app.getByRole('button', { name: 'Clear selection' }).boundingBox()
  expect(clear!.width).toBeGreaterThan(30); expect(clear!.x + clear!.width).toBeLessThanOrEqual(box!.x + box!.width)
  await app.setViewportSize({ width: 1280, height: 720 })
  const tasks = await format(app, 'Markdown', () => dock(app))
  expect(await tasks.files()).toEqual(['REL-1 Ship it.md', 'REL-2 Tell people.md'])

  await go(app, 'projects/P1/docs')
  const folder = await format(app, 'Markdown', () => app.getByRole('button', { name: 'More for Design' }).click(), true)
  expect([folder.name, await folder.files()]).toEqual(['Design.zip', ['Spec.md']])

  await app.getByRole('button', { name: 'Project actions' }).click()
  await app.getByRole('menuitem', { name: 'Download project' }).click()
  const whole = await saved(app, () => app.getByRole('menuitem', { name: 'Markdown' }).click())
  expect([whole.name, await whole.files()]).toEqual(['Relay.zip', ['Docs/Design/Spec.md', 'Overview.md', 'Tasks.csv', 'Tasks/REL-1 Ship it.md', 'Tasks/REL-2 Tell people.md']])

  await go(app, 'projects/P1/github?show=code&path=src')
  const code = await saved(app, () => app.getByRole('button', { name: 'Download this folder' }).click())
  expect([code.name, await code.files()]).toEqual(['src.zip', ['a.ts', 'lib/b.ts']])
  await go(app, 'projects/P1/github?show=code&path=src/a.ts')
  const file = await saved(app, () => app.locator('.gh-file-card').getByRole('button', { name: 'Download', exact: true }).click())
  expect([file.name, file.text()]).toEqual(['a.ts', 'export const a = 1'])
})

test('Drive: a Doc becomes a Word file, several a .zip', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app)
  const csv = google.files.find(f => f.name === 'receiver-logs.csv')!, doc = google.files.find(f => f.name === 'Relay launch plan')!
  google.files = [{ ...csv, parents: ['root'] }, { ...doc, parents: ['root'] }]
  await app.reload()
  await go(app, 'google/drive')
  expect((await format(app, 'Word', () => app.getByRole('button', { name: 'More for “Relay launch plan”' }).click(), true)).name).toBe('Relay launch plan.docx')
  expect((await format(app, 'PDF', () => app.getByRole('button', { name: 'More for “Relay launch plan”' }).click(), true)).name).toBe('Relay launch plan.pdf')
  await app.getByRole('checkbox', { name: /all/i }).first().click()
  const both = await format(app, 'Office files', () => dock(app))
  expect(await both.files()).toEqual(['Relay launch plan.docx', 'receiver-logs.csv'])
})

test('Download all, without ticking: a list, what a filter leaves, a project’s notes in their folders', async ({ app }) => {
  await table(app, 'projects', [project])
  await table(app, 'folders', [{ ...base, id: 'F1', projectId: 'P1', parentId: null, name: 'Design' }])
  const n = (id: string, title: string, folderId: string | null) => ({ ...base, id, projectId: 'P1', taskId: null, folderId, kind: 'note', title, body: `${title} text`, pinned: false })
  await table(app, 'notes', [n('N1', 'Top', null), n('N2', 'Colours', 'F1')])
  await app.reload()
  await go(app, 'projects/P1/notes')
  const all = await format(app, 'Markdown', () => app.getByRole('button', { name: 'Download all notes' }).click())
  expect([all.name, await all.files()]).toEqual(['Relay notes.zip', ['Design/Colours.md', 'Top.md']])
  await app.getByRole('link', { name: 'Notes', exact: true }).first().click()
  await expect(app.getByRole('button', { name: 'Download all notes' })).toBeVisible()
  await shot(app, 'all-notes')
  await app.getByPlaceholder('Find a note…').fill('colours')
  expect((await format(app, 'Markdown', () => app.getByRole('button', { name: 'Download the 1 note shown' }).click())).name).toBe('Colours.md')
  await app.setViewportSize({ width: 390, height: 800 }); await app.waitForTimeout(400)
  await shot(app, 'all-notes-narrow')
})

test('Google: mail, calendar, photos, contacts, a long Drive list, and all services at once', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app, { services: ['drive', 'docs', 'calendar', 'gmail', 'photos', 'contacts'], scopes: ['drive.file', 'drive', 'calendar.events', 'calendar.calendarlist.readonly', 'gmail.modify', 'photospicker.mediaitems.readonly', 'contacts.readonly', 'contacts.other.readonly'] })
  await app.reload()

  await go(app, 'google/gmail')
  await expect(app.locator('.g-thread').first()).toBeVisible()
  const all = await format(app, 'Mail files', () => app.getByRole('button', { name: /^Download all/ }).click())
  expect(all.name).toMatch(/^Gmail Inbox .*\.zip$/)
  expect((await all.files()).filter(f => f.endsWith('.eml'))).toHaveLength(6)
  for (const t of ['Docs for signature checks', 'Your receipt for November']) await app.locator('.g-thread', { hasText: t }).getByRole('checkbox', { name: 'Select' }).click()
  await shot(app, 'mail-picking')
  const [bar, close] = await Promise.all([app.locator('.dt-dock').boundingBox(), app.getByRole('button', { name: 'Clear selection' }).boundingBox()])
  expect(close!.x + close!.width).toBeLessThanOrEqual(bar!.x + bar!.width)
  await app.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await app.setViewportSize({ width: 390, height: 800 }); await app.waitForTimeout(500)
  await shot(app, 'mail-narrow-dark')
  expect(await app.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await app.setViewportSize({ width: 1280, height: 720 }); await app.waitForTimeout(300)
  const two = await format(app, 'Mail files', () => dock(app))
  expect((await two.files()).map(f => f.slice(11))).toEqual(expect.arrayContaining(['Docs for signature checks.eml', 'Your receipt for November.eml']))
  await expect(app.locator('.dt-dock')).toHaveCount(0)
  await app.getByRole('button', { name: /Lunch when you are in Porto/ }).click()
  const mail = await format(app, 'Mail files', () => app.locator('.g-mail-head').getByRole('button', { name: 'More' }).click(), true)
  expect(mail.name).toMatch(/Lunch when you are in Porto-\.eml$/); expect(mail.text()).toContain('I am around all week.')

  await go(app, 'google/calendar?view=list')
  await expect(app.locator('.g-agenda-row').first()).toBeVisible()
  await app.locator('.page-head, header').getByRole('button', { name: 'Download' }).first().click()
  await shot(app, 'calendar-menu')
  await app.keyboard.press('Escape')
  await app.setViewportSize({ width: 390, height: 800 }); await app.waitForTimeout(500)
  await shot(app, 'calendar-narrow-dark')
  expect(await app.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await app.setViewportSize({ width: 1280, height: 720 }); await app.waitForTimeout(300)
  await app.locator('.page-head, header').getByRole('button', { name: 'Download' }).first().click()
  await app.getByRole('menuitem').first().click()
  const shown = await saved(app, () => app.getByRole('menuitem', { name: 'Calendar file' }).click())
  expect(shown.name).toMatch(/\.zip$/); expect((await shown.files()).length).toBeGreaterThan(1)
  await app.locator('.g-agenda-row', { hasText: 'Dentist' }).click()
  const event = await format(app, 'Calendar file', () => app.locator('.win[data-place="side"]').getByRole('button', { name: 'Download' }).click())
  expect(event.name).toBe('Dentist.ics'); expect(event.text()).toContain('LOCATION:Rua do Almada 12')
  // Windows come back after a reload, and this one would lie over the buttons of the next page.
  await app.locator('.win[data-place="side"]').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(app.locator('.win')).toHaveCount(0)

  const png = { ...base, projectId: null, folderId: null, template: 'blank', format: 'file', body: '' }
  await table(app, 'docs', ['a', 'b'].map(x => ({ ...png, id: `I${x}`, title: x, file: { name: `${x}.png`, mime: 'image/png', size: 4 } })))
  await table(app, 'files', ['a', 'b'].map(x => ({ id: `I${x}`, data: btoa('png!') })))
  await go(app, 'google/photos'); await app.reload()
  expect(await (await format(app, 'As it is', () => app.getByRole('button', { name: /^Download all/ }).click())).files()).toEqual(['a.png', 'b.png'])
  await app.locator('.g-photos li', { has: app.getByRole('link', { name: 'Open a', exact: true }) }).getByRole('checkbox').click()
  await shot(app, 'photos-picking')
  expect((await format(app, 'As it is', () => dock(app))).name).toBe('a.png')

  await go(app, 'settings/connections')
  await app.getByRole('button', { name: 'More for Google Contacts' }).click()
  await app.getByRole('menuitem', { name: 'Download all of it' }).click()
  const people = await saved(app, () => app.getByRole('menuitem', { name: 'Excel' }).click())
  expect(await people.files()).toEqual(['Contacts/Contacts.xlsx', 'Contacts/People you have written to.xlsx'])
  await app.getByRole('button', { name: 'Download…' }).click()
  await shot(app, 'google-chooser')
  const every = await (await saved(app, () => app.getByRole('dialog').getByRole('button', { name: 'Download', exact: true }).click())).files()
  expect([...new Set(every.map(f => f.split('/')[0]))]).toEqual(expect.arrayContaining(['Calendar', 'Contacts', 'Drive', 'Gmail', 'Photos']))
  expect(every).toContain('Drive/Relay/Architecture.png'); expect(every).not.toContain('Not downloaded.txt')

  const like = google.files.find(f => f.name === 'receiver-logs.csv')!
  google.files = Array.from({ length: 120 }, (_, i) => ({ ...like, id: `many${i}`, name: `log-${i}.csv` }))
  await go(app, 'google/drive'); await app.reload()
  expect(await (await format(app, /./, () => app.getByRole('button', { name: 'Download all files' }).click())).files()).toHaveLength(120)
})

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
test('every format: Word with its picture, a web page, plain text, Excel, and a PDF to print', async ({ app }) => {
  await table(app, 'projects', [project])
  await table(app, 'docs', [{ ...base, id: 'I1', projectId: 'P1', folderId: null, title: 'dot', template: 'blank', format: 'file', file: { name: 'dot.png', mime: 'image/png', size: 68 }, body: '' }])
  await table(app, 'files', [{ id: 'I1', data: PNG }])
  const body = '## Aim\n\nGo **now** to [the site](https://example.com).\n\n1. One\n2. Two\n\n- [x] Done\n\n| Key | Value |\n|---|---|\n| a | 1 |\n\n![dot](file:I1)\n\n```js\nconst a = 1 < 2\n```'
  const n = (id: string, title: string, body: string) => ({ ...base, id, projectId: 'P1', taskId: null, folderId: null, kind: 'note', title, body, pinned: false })
  await table(app, 'notes', [n('N1', 'Plan', body), n('N2', 'Other', 'Short')])
  await app.reload(); await go(app, 'projects/P1/notes')
  const menu = () => app.locator('.item-card.note', { hasText: 'Plan' }).getByRole('button', { name: 'Note actions' }).click()

  const word = await format(app, 'Word', menu, true), zip = await JSZip.loadAsync(word.bytes), xml = await zip.file('word/document.xml')!.async('string')
  expect(word.name).toBe('Plan.docx')
  for (const s of ['Aim', '<w:b/>', 'the site', '<w:tbl>', 'const a = 1 &lt; 2', '<w:drawing>']) expect(xml).toContain(s)
  expect(Object.keys(zip.files).filter(f => /^word\/media\/.+/.test(f))).toHaveLength(1)
  expect(await app.evaluate(x => new DOMParser().parseFromString(x, 'application/xml').querySelector('parsererror')?.textContent ?? null, xml)).toBeNull()
  const page = (await format(app, 'Web page', menu, true)).text()
  expect(page).toContain('<table'); expect(page).toContain('data:image/png;base64,')
  const plain = (await format(app, 'Plain text', menu, true)).text()
  expect(plain).toContain('1. One'); expect(plain).toContain('[x] Done'); expect(plain).not.toContain('**')

  await tick(app, '.item-card.note').click(); await app.getByRole('checkbox', { name: /Select all|All/ }).first().click()
  await dock(app); await app.waitForTimeout(300); await shot(app, 'formats-many')
  const joined = await saved(app, () => app.getByRole('menuitem', { name: 'Word' }).nth(1).click())
  expect(joined.name).toMatch(/^Notes .*\.docx$/)
  await tick(app, '.item-card.note').click(); await app.getByRole('checkbox', { name: /Select all|All/ }).first().click()
  const sheet = await format(app, 'Excel', () => dock(app))
  const cells = await (await JSZip.loadAsync(sheet.bytes)).file('xl/worksheets/sheet1.xml')!.async('string')
  expect(cells).toContain('Plan'); expect(cells).toContain('Other')

  // Printing opens the browser's own window, which a test can't see: what is printed is.
  await app.evaluate(() => { const w = window as any; w.printed = []; new MutationObserver(l => { for (const m of l) for (const x of m.addedNodes) if ((x as HTMLElement).dataset?.print !== undefined) void fetch((x as HTMLIFrameElement).src).then(r => r.text()).then(t => w.printed.push(t)) }).observe(document.body, { childList: true }) })
  await menu(); await app.getByRole('menuitem', { name: 'Download' }).click(); await app.getByRole('menuitem', { name: 'PDF' }).click()
  await expect.poll(() => app.evaluate(() => (window as any).printed[0] ?? '')).toContain('const')
  await expect(app.locator('.toast').last()).toContainText('Save as PDF')
})

/** Something in every list. */
async function fill(app: Page) {
  await table(app, 'projects', [project])
  await table(app, 'tasks', [task(1, 'Ship it'), task(2, 'Tell people')])
  const note = (id: string, kind: string) => ({ ...base, id, projectId: 'P1', taskId: null, folderId: null, kind, title: id, body: '## Next\n\nGo on', pinned: false })
  await table(app, 'notes', [note('N1', 'note'), note('N2', 'note'), note('H1', 'handoff'), note('H2', 'handoff')])
  await table(app, 'snippets', ['S1', 'S2'].map(id => ({ ...base, id, projectId: null, title: id, body: 'ls', language: 'bash', tags: [] })))
  await table(app, 'milestones', ['M1', 'M2'].map(id => ({ ...base, id, projectId: 'P1', phaseId: 'PH', title: id, finishLine: '', startDate: null, targetDate: '2030-01-01', completedAt: null, customStatus: null })))
  await table(app, 'phases', [{ ...base, id: 'PH', projectId: 'P1', title: 'Build', goal: '' }])
  await app.reload()
}
const every = (app: Page) => async (to: string, item: string, name: string, view?: string) => {
  await go(app, to)
  if (view) await app.getByRole('radio', { name: view, exact: true }).or(app.getByRole('button', { name: view, exact: true })).first().click()
  const items = app.locator(item)
  await expect(items.first()).toBeVisible(); await expect(app.locator('.main .skel')).toHaveCount(0)
  const n = await items.count()
  for (let i = 0; i < n; i++) await expect(items.nth(i).getByRole('checkbox', { name: /^Select/ })).toHaveCount(1)
  await items.first().getByRole('checkbox', { name: /^Select/ }).click()
  await expect(app.locator('.dt-dock-num')).toHaveText('1')
  await app.waitForTimeout(350); await shot(app, `ticks-${name}`)
  // Nothing hides under the box, it is on the card, and it is square.
  const mark = await items.first().locator('.checkbox svg').first().boundingBox()
  expect(Math.abs(mark!.width - mark!.height)).toBeLessThan(1); expect(mark!.width).toBeGreaterThan(15)
  const [b, c] = await Promise.all([items.first().locator('.dt-pick, .dt-tick').first().boundingBox(), items.first().boundingBox()])
  expect(b!.x).toBeGreaterThanOrEqual(c!.x - 1); expect(b!.x + b!.width).toBeLessThanOrEqual(c!.x + c!.width)
  await app.getByRole('button', { name: 'Clear selection' }).click()
  await expect(app.locator('.dt-dock')).toHaveCount(0)
}

test('a box on every row and card, in every view', async ({ app }) => {
  await fill(app); const all = every(app)
  await all('projects', '.project-card', 'projects')
  await all('snippets', '.snippet-card', 'snippets')
  await all('projects/P1/notes', '.item-card.note', 'notes')
  await all('projects/P1/notes', '.dt-table tbody tr', 'notes-table', 'Table')
  await all('projects/P1/tasks', '[data-testid="task-row"]', 'tasks')
  await all('projects/P1/tasks', '.board-card', 'board', 'Board')
})

test('a box in handoffs, the roadmap, Trash and Activity; a click still opens', async ({ app }) => {
  await fill(app); const all = every(app)
  await all('projects/P1/handoff', '.handoff', 'handoffs')
  await all('projects/P1/roadmap', '.rm-row', 'roadmap')
  await all('projects/P1/roadmap', '.gantt-row', 'timeline', 'Timeline')
  await app.locator('.gantt-label').first().click()
  await expect(app.getByLabel('Milestone details').first()).toBeVisible()
  await app.keyboard.press('Escape')
  await go(app, 'projects/P1/tasks'); await app.getByRole('radio', { name: 'List', exact: true }).or(app.getByRole('button', { name: 'List', exact: true })).first().click()
  for (const _ of [1, 2]) { await app.getByTestId('task-row').first().getByRole('button', { name: /Actions|More/ }).last().click(); await app.getByRole('menuitem', { name: 'Move to Trash' }).click(); await app.waitForTimeout(200) }
  await all('trash', '.row', 'trash')
  await all('activity', '.feed li', 'activity')
  await go(app, 'trash')
  await tick(app, '.row').click(); await app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Restore' }).click()
  await expect(app.locator('.main .row')).toHaveCount(1)
})
