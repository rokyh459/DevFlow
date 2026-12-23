import { mkdirSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { erdBlocks } from '../src/core/erd/block'
import { expect, settled, test } from './fixtures'

/** With OUT=<dir> each step is also kept as pictures, in both themes and at both sizes. */
const OUT = process.env.OUT
if (OUT) test.setTimeout(150_000)
async function shoot(page: Page, name: string, wide = true) {
  if (!OUT) return
  mkdirSync(OUT, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { localStorage.setItem('devflow-theme', t); document.documentElement.dataset.theme = t }, theme)
    for (const width of wide ? [1280, 390] : [1280]) { await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png` }) }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
  await page.waitForTimeout(300)
}
const code = (page: Page) => page.locator('.erd-page .erd-code .cm-content')
const text = (page: Page) => code(page).evaluate(el => [...el.querySelectorAll('.cm-line')].map(l => l.textContent).join('\n'))
/** The diagram as it is stored in the doc: the nth of the doc that is open. */
const stored = async (page: Page, nth = 0) => {
  const doc = await page.evaluate(() => new Promise<any>((ok, no) => {
    const id = location.hash.split('/').pop()!.split('?')[0]
    indexedDB.databases().then(async all => {
      for (const { name } of all) {
        const doc = await new Promise<any>(done => { const r = indexedDB.open(name!); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) { d.close(); return done(null) } const q = d.transaction('docs').objectStore('docs').get(id); q.onsuccess = () => { d.close(); done(q.result) } } })
        if (doc) return ok(doc)
      }
      ok(null)
    }, no)
  }))
  const block = erdBlocks(doc.body)[nth]
  return { id: doc.id as string, body: doc.body as string, format: doc.format as string, text: block?.text, places: block?.places ?? {} }
}
const prose = (page: Page) => page.locator('#root .ProseMirror').first()
/** A blank doc, with an ER diagram put in from its "/" menu. */
async function create(page: Page, from: 'example' | 'empty') {
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await page.getByLabel('Name of the new doc').fill('Shop')
  // It is a block of a doc, not a kind of doc.
  await page.getByRole('combobox', { name: 'Format' }).click()
  await expect(page.getByRole('option', { name: /Web page/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /ER diagram/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Template:/ }).click(); await page.waitForTimeout(500)
  await expect(page.locator('[data-template="erd"]')).toHaveCount(0)
  await page.locator('[data-template="blank"]').click()
  await page.getByRole('button', { name: 'Create doc' }).click()
  await insert(page)
  if (from === 'example') await page.getByRole('button', { name: 'Start from an example' }).click()
}
async function insert(page: Page, name = '') {
  // Under what is there: a click on a diagram opens it.
  await prose(page).locator('> p').last().click()
  await page.keyboard.type('/erd', { delay: 40 })
  const item = page.getByRole('option', { name: /ER diagram/ })
  await expect(item).toBeVisible()
  if (!name) await shoot(page, 'slash', false)
  await page.keyboard.press('Enter')
  await expect(page.locator('.erd')).toBeVisible()
}
const done = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(page.locator('.erd-page')).toHaveCount(0) }
const open = (page: Page, nth = 0) => page.locator('#root').getByRole('button', { name: 'Change the ER diagram' }).nth(nth).click()
const drawn = (page: Page) => page.waitForFunction(() => !document.getElementById('snapshot') && document.querySelector('.erd .db-diagram') && !document.querySelector('.db-dia-busy'), null, { timeout: 20_000 })

test('an ER diagram is made, written, changed on the canvas, undone and turned into tasks', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'example')
  await drawn(page)
  await page.waitForTimeout(800)
  await shoot(page, 'example')
  await expect.poll(async () => (await stored(page)).text).toContain('users')
  // In the doc it is a picture. Opened again and only looked at, nothing is saved over it.
  await done(page)
  await expect(page.locator('#root .erd-svg')).toBeVisible()
  await shoot(page, 'in-doc')
  await page.waitForTimeout(1500)
  const first = (await stored(page)).body
  expect((await stored(page)).format).toBe('md')
  await open(page); await drawn(page); await page.waitForTimeout(600); await page.keyboard.press('Escape')
  await expect(page.locator('.erd-page')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect((await stored(page)).body).toBe(first)
  await open(page); await drawn(page)

  // Written in the code: drawn, and saved with where the tables stand.
  await code(page).click(); await page.keyboard.press('Control+End')
  await page.keyboard.type('\ntags {\n  id uuid pk\n', { delay: 15 })
  await expect.poll(async () => Object.keys((await stored(page)).places ?? {}).includes('tags')).toBe(true)
  const before = await stored(page)

  // Added by a double click on empty canvas, named in the panel, undone from the code.
  const canvas = page.locator('.erd .db-diagram > canvas').first(), box = (await canvas.boundingBox())!
  await page.mouse.dblclick(box.x + 24, box.y + box.height - 60)
  const panel = page.locator('.erd-side')
  await expect(panel).toBeVisible()
  await panel.getByLabel('Name of the table').fill('invoices'); await page.keyboard.press('Enter')
  await expect.poll(() => text(page)).toContain('invoices {')
  await panel.getByLabel(/^New column/).fill('total decimal(10,2) null'); await page.keyboard.press('Enter')
  await expect.poll(() => text(page)).toContain('total decimal(10,2) null')
  await panel.getByRole('button', { name: 'Violet' }).click()
  await expect.poll(() => text(page)).toMatch(/invoices \[color: purple\] \{/)
  await expect.poll(async () => !!(await stored(page)).places.invoices).toBe(true)
  await shoot(page, 'panel')
  // Scrolled, what goes under the header fades out.
  await page.setViewportSize({ width: 1280, height: 420 })
  const body = page.locator('.erd-side > .edge-y'), edge = () => body.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--edge-a')))
  expect(await edge()).toBe(0)
  await body.evaluate(el => { el.scrollTop = 30 }); await expect.poll(edge).toBeGreaterThan(5)
  await shoot1(page, 'faded')
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(400)
  // A relation shows both ends, leads to the other table, and says its kind with the names of the two.
  await page.locator('.erd-side').getByRole('button', { name: 'Close' }).click()
  const spot = await stored(page), view = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, spot.id)
  await page.mouse.click(box.x + view.x + (spot.places.projects[0] + 80) * view.k, box.y + view.y + (spot.places.projects[1] + 20) * view.k)
  const row = page.locator('.erd-relations li')
  await expect(row).toContainText('owner_id'); await expect(row).toContainText('users.id')
  await shoot(page, 'relation')
  // Made wider by its edge, kept for the next table and after closing, and put back with a double click.
  const wide = async () => (await panel.boundingBox())!.width, usual = await wide(), grip = panel.getByRole('separator'), g = (await grip.boundingBox())!
  await page.mouse.move(g.x + 5, g.y + 100); await page.mouse.down(); await page.mouse.move(g.x - 115, g.y + 120, { steps: 5 }); await page.mouse.up()
  expect(Math.round(await wide())).toBe(Math.round(usual + 120))
  await shoot1(page, 'wide')
  await grip.focus(); await page.keyboard.press('ArrowRight'); expect(Math.round(await wide())).toBe(Math.round(usual + 104))
  await row.getByRole('button', { name: 'users.id' }).click(); await expect(panel.getByLabel('Name of the table')).toHaveValue('users')
  expect(Math.round(await wide())).toBe(Math.round(usual + 104))
  await row.getByRole('button', { name: 'projects.owner_id' }).click(); await expect(panel.getByLabel('Name of the table')).toHaveValue('projects')
  await grip.dblclick(); expect(Math.round(await wide())).toBe(Math.round(usual))
  await row.getByRole('combobox').click(); await page.waitForTimeout(300); await shoot1(page, 'kinds')
  await page.getByRole('option', { name: /One to one/ }).click()
  await expect.poll(() => text(page)).toContain('projects.owner_id - users.id')
  await row.getByRole('button', { name: 'users.id' }).click()
  await expect(panel.getByLabel('Name of the table')).toHaveValue('users')
  const kept = (await stored(page)).places
  for (const [name, at] of Object.entries(before.places)) expect(kept[name], name).toEqual(at)
  await code(page).click()
  for (let i = 0; i < 12 && (await text(page)).includes('[color: purple]'); i++) await page.keyboard.press('Control+z')
  expect(await text(page)).not.toContain('[color: purple]')

  // A line that can't be read is said under the code, and the rest stays drawn.
  await page.keyboard.press('Control+End'); await page.keyboard.type('\nusers >\n')
  await expect(page.locator('.erd-problem')).toBeVisible()
  await shoot(page, 'problem', false)

  await page.waitForTimeout(1500)
  await page.reload(); await page.waitForFunction(() => !document.getElementById('snapshot')); await open(page); await drawn(page)
  expect(await text(page)).toContain('invoices')

  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'SQL…' }).click(); await settled(page)
  await expect(page.locator('.erd-sql')).toContainText('CREATE TABLE')
  await shoot(page, 'sql')
  await page.locator('.win').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /^(Make tasks|Tasks)$/ }).click(); await settled(page)
  await shoot(page, 'tasks', false)
  await page.getByRole('button', { name: /^Make \d+ tasks$/ }).click()
  await expect(page.locator('.win')).toHaveCount(0)
  await done(page)
  await page.evaluate(() => { location.hash = '#/inbox' })
  await expect(page.getByText(/invoices/).first()).toBeVisible()
})

test('typing in a diagram of 200 tables keeps every table where it is', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'empty')
  await drawn(page)
  await shoot(page, 'empty')
  const big = Array.from({ length: 200 }, (_, n) => `table_${n} {\n  id uuid pk\n  parent uuid\n  name string\n}`).join('\n') + Array.from({ length: 199 }, (_, n) => `\ntable_${n + 1}.parent > table_${n >> 1}.id`).join('') + '\n'
  await code(page).click()
  await code(page).evaluate((el, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, big)
  await expect.poll(async () => Object.keys((await stored(page)).places ?? {}).length, { timeout: 30_000 }).toBe(200)
  await page.waitForTimeout(1500)
  await shoot(page, 'huge', false)
  const before = (await stored(page)).places
  const long = await page.evaluate(() => { const w = window as any; w.__long = []; new PerformanceObserver(l => { for (const e of l.getEntries()) w.__long.push(Math.round(e.duration)) }).observe({ entryTypes: ['longtask'] }); return true })
  expect(long).toBe(true)
  await page.keyboard.press('Control+End'); await page.keyboard.type('extra {\n  id uuid pk', { delay: 60 })
  await expect.poll(async () => !!(await stored(page)).places.extra, { timeout: 15_000 }).toBe(true)
  const after = (await stored(page)).places
  for (const [name, at] of Object.entries(before)) expect(after[name], name).toEqual(at)
  const tasks: number[] = await page.evaluate(() => (window as any).__long)
  console.log(`long tasks while typing: ${tasks.length}, longest ${Math.max(0, ...tasks)} ms`)
})

test('a line pulled from a column to a table ties them', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'empty')
  await drawn(page)
  await code(page).click()
  await code(page).evaluate((el, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, 'users {\n  id uuid pk\n}\nposts {\n  id uuid pk\n}\n')
  await expect.poll(async () => Object.keys((await stored(page)).places ?? {}).length).toBe(2)
  await page.waitForTimeout(1200)
  // Where the rows are on screen: from the places that are stored and the view, which is written down when the page is left.
  const box = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!, { places, id } = await stored(page)
  const view = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, id)
  const on = (x: number, y: number): [number, number] => [box.x + view.x + x * view.k, box.y + view.y + y * view.k]
  const from = on(places.posts[0] + 264, places.posts[1] + 38 + 14), to = on(places.users[0] + 100, places.users[1] + 12)
  await page.mouse.move(from[0] - 3, from[1]); await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 20, { steps: 6 }); await page.mouse.move(...to, { steps: 6 })
  await shoot1(page, 'pull')
  await page.mouse.up()
  // From a key to a table: that table gets the column that points back.
  await expect.poll(() => text(page)).toContain('post_id uuid fk')
  expect(await text(page)).toContain('posts.id < users.post_id')
  await page.waitForTimeout(500)
  await shoot1(page, 'pulled')
})

test('what another tab writes shows here, and the tables of a database are brought in', async ({ app: page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const column = (name: string, more = {}) => ({ name, type: 'integer', nullable: false, primary: name === 'id', ...more })
  const tables = [{ schema: 'public', name: 'customers', comment: '', columns: [column('id'), column('mail', { type: 'character varying(80)', nullable: true })], foreignKeys: [], uniques: [] },
    { schema: 'public', name: 'orders', comment: '', columns: [column('id'), column('customer_id')], foreignKeys: [{ name: 'fk', columns: ['customer_id'], schema: 'public', table: 'customers', targets: ['id'] }], uniques: [] }]
  await page.evaluate(() => chrome.storage.local.set({ devflow_db_servers: [{ id: 'S1', name: 'Shop', engine: 'postgres', host: '127.0.0.1', port: 5432, user: 'u', password: 'p', database: '', source: 'manual', createdAt: '2026-01-01T00:00:00.000Z' }] }))
  await page.addInitScript(tables => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (m: any, ...rest: any[]) => m?.type !== 'devflow:db' ? send(m, ...rest)
      : Promise.resolve({ ok: true, result: m.request.op === 'databases' ? { databases: [{ name: 'postgres', size: 7e6 }, { name: 'shop', size: 9e7 }] } : m.request.op === 'schema' ? { tables: m.request.database === 'shop' ? tables : [] } : m.request.op === 'ping' ? { version: '0.7.0', engines: ['postgres'] } : { servers: [] } })
  }, tables)
  await create(page, 'example'); await drawn(page)
  await page.waitForTimeout(1500)
  await page.reload(); await page.waitForFunction(() => !document.getElementById('snapshot')); await open(page); await drawn(page)
  const other = await context.newPage()
  await other.goto(page.url()); await other.waitForFunction(() => !document.getElementById('snapshot')); await open(other); await drawn(other)
  await code(other).click(); await other.keyboard.press('Control+End'); await other.keyboard.type('teams { id uuid pk')
  await expect.poll(() => text(page), { timeout: 10_000 }).toMatch(/^teams \{ id uuid pk/m)
  await other.close()
  await page.getByRole('button', { name: 'From a database' }).click(); await settled(page)
  // The empty one says where the tables may be.
  await page.getByRole('combobox', { name: 'Database' }).click()
  await page.getByRole('option', { name: /^postgres/ }).click()
  await expect(page.locator('.erd-none')).toContainText('has no tables')
  await shoot(page, 'none', false)
  await page.locator('.erd-none').getByRole('button', { name: 'shop' }).click()
  await expect(page.getByRole('button', { name: 'Bring in 2 tables' })).toBeEnabled()
  await shoot(page, 'database', false)
  await page.getByRole('button', { name: 'Bring in 2 tables' }).click()
  await expect.poll(() => text(page)).toContain('orders.customer_id > customers.id')
  expect(await text(page)).toContain('mail varchar(80) null')
  expect(await text(page)).toContain('teams {')
  await page.waitForTimeout(1500)
  await shoot(page, 'brought', false)
})
test('the planner goes back to the doc, or gets small in it and large again, with nothing lost', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'example'); await drawn(page)
  await code(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type('tags {\n  id uuid pk')
  await page.getByRole('button', { name: 'Minimize into the doc' }).click()
  const small = page.locator('.erd-page.in-doc')
  await expect(small).toBeVisible()
  await expect(prose(page)).toBeVisible()
  const box = (await small.boundingBox())!
  expect(box.width).toBeGreaterThan(400); expect(box.width).toBeLessThan(1000); expect(box.height).toBeGreaterThan(300)
  await page.waitForTimeout(700)
  // All tables stay in view when the space for them changes.
  const inView = async () => {
    const { places, id } = await stored(page), at = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
    const v = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, id)
    return Object.values(places).every(([x, y]) => x * v.k + v.x >= 0 && y * v.k + v.y >= 0 && (x + 264) * v.k + v.x <= at.width && (y + 40) * v.k + v.y <= at.height)
  }
  expect(await inView()).toBe(true)
  for (const name of ['Diagram', 'Both']) { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(400); expect(await inView(), name).toBe(true) }
  await shoot(page, 'small')
  // Worked on where it is: the canvas takes a double click, the panel a name, and the doc none of the keys.
  const canvas = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
  await page.mouse.dblclick(canvas.x + 30, canvas.y + canvas.height - 70)
  await page.locator('.erd-side').getByLabel('Name of the table').fill('extra'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(page)).text).toMatch(/tags \{[^]*extra \{/)
  await prose(page).locator('> p').last().click(); await page.keyboard.type('Beside it.')
  await expect(small).toBeVisible()
  await expect.poll(async () => (await stored(page)).body).toContain('Beside it.')
  // And back in the code, by mouse and by keyboard.
  await code(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type('more { id int')
  await expect.poll(async () => (await stored(page)).text).toContain('more { id int')
  await prose(page).locator('> p').last().click(); await page.keyboard.type(' And again.')
  await code(page).focus(); await page.keyboard.press('Control+End'); await page.keyboard.type('// said')
  await expect.poll(async () => (await stored(page)).text).toContain('// said')
  expect((await stored(page)).body).toContain('Beside it. And again.')
  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect(page.locator('.erd-page:not(.in-doc)')).toBeVisible()
  await expect(page.locator('.erd').getByRole('button', { name: 'Back to the doc' })).toBeVisible()
  await page.waitForTimeout(400); await shoot(page, 'full')
  await page.getByRole('button', { name: 'Back to the doc' }).click()
  await expect(page.locator('.erd-page')).toHaveCount(0)
  await expect(page.locator('#root .erd-svg')).toContainText('extra')
  // Pointing at the picture offers both.
  await page.locator('#root .ed-erd-frame').hover(); await page.waitForTimeout(300); await shoot(page, 'hover')
  await page.locator('#root .ed-erd-frame').hover()
  await page.getByRole('button', { name: 'Edit here' }).click(); await expect(small).toBeVisible(); await done(page)
  await page.locator('#root .ed-erd-frame').hover()
  await page.getByRole('button', { name: 'Full screen' }).click(); await expect(page.locator('.erd-page:not(.in-doc)')).toBeVisible(); await done(page)
  // Opened small when it was left small.
  await open(page); await page.getByRole('button', { name: 'Minimize into the doc' }).click(); await done(page)
  await open(page); await expect(small).toBeVisible()
  await done(page)
})
test('a large database brought into a diagram is laid out in areas, all in view', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const kinds = ['invoice', 'task', 'mail', 'case', 'video', 'court', 'media', 'sms', 'party', 'site', 'pay', 'note']
  const own = kinds.flatMap(k => [k, ...Array.from({ length: 9 }, (_, i) => `${k}_part_${i}`)])
  const schema = process.env.SCHEMA ? readFileSync(process.env.SCHEMA, 'utf8') : JSON.stringify(['user', ...own].map(name => { const to = name === 'user' ? [] : name.includes('_') ? ['user', name.split('_')[0]] : ['user']
    return { schema: 'public', name, comment: '', uniques: [], columns: ['id', ...to.map(t => `${t}_id`), 'a', 'b'].map(c => ({ name: c, type: 'uuid', nullable: false, primary: c === 'id' })), foreignKeys: to.map(t => ({ name: t, columns: [`${t}_id`], schema: 'public', table: t, targets: ['id'] })) } }))
  await page.evaluate(() => chrome.storage.local.set({ devflow_db_servers: [{ id: 'S1', name: 'Shop', engine: 'postgres', host: '127.0.0.1', port: 5432, user: 'u', password: 'p', database: 'shop', source: 'manual', createdAt: '2026-01-01T00:00:00.000Z' }] }))
  await page.addInitScript(tables => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (m: any, ...rest: any[]) => m?.type !== 'devflow:db' ? send(m, ...rest)
      : Promise.resolve({ ok: true, result: m.request.op === 'databases' ? { databases: [{ name: 'postgres', size: 7e6 }, { name: 'shop', size: 9e7 }] } : m.request.op === 'schema' ? { tables: JSON.parse(tables) } : m.request.op === 'ping' ? { version: '0.7.0', engines: ['postgres'] } : { servers: [] } })
  }, schema)
  await create(page, 'example'); await drawn(page); await page.waitForTimeout(1500)
  await page.reload(); await page.waitForFunction(() => !document.getElementById('snapshot')); await open(page); await drawn(page)
  await page.getByRole('button', { name: 'From a database' }).click(); await settled(page)
  // The database the connection is for is chosen already.
  await page.getByRole('button', { name: /^Bring in \d+ tables$/ }).click()
  const many = JSON.parse(schema).length
  await expect.poll(async () => Object.keys((await stored(page)).places).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(many)
  await page.waitForTimeout(1500)
  const { places, id } = await stored(page), at = Object.values(places), w = Math.max(...at.map(p => p[0])) - Math.min(...at.map(p => p[0])), h = Math.max(...at.map(p => p[1])) - Math.min(...at.map(p => p[1]))
  expect(w / h).toBeGreaterThan(0.7); expect(w / h).toBeLessThan(3)
  const v = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, id), box = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
  for (const [x, y] of at) { expect(x * v.k + v.x).toBeGreaterThanOrEqual(0); expect((x + 264) * v.k + v.x).toBeLessThanOrEqual(box.width); expect(y * v.k + v.y).toBeGreaterThanOrEqual(0); expect(y * v.k + v.y).toBeLessThanOrEqual(box.height) }
  await shoot(page, 'areas', false)
  await done(page); await shoot(page, 'areas-doc', false)
})
const shoot1 = async (page: Page, name: string) => { if (OUT) { mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: `${OUT}/${name}.png` }) } }

test('a doc holds words and several diagrams, each its own, and undo in the doc brings one back', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'example'); await drawn(page); await done(page)
  await insert(page, 'second'); await drawn(page)
  await code(page).click(); await page.keyboard.type('solo {\nid uuid pk')
  await expect.poll(async () => (await stored(page, 1)).text ?? '').toContain('solo {')
  await done(page)
  await expect(page.locator('#root .erd-svg')).toHaveCount(2)
  await page.getByLabel('Caption').nth(1).fill('Just one')
  await expect.poll(async () => (await stored(page)).body).toContain('title="Just one"')
  await prose(page).locator('> p').last().click(); await page.keyboard.type('Words after.')
  await expect.poll(async () => (await stored(page)).body).toMatch(/users[^]*solo[^]*Words after\./)
  await shoot(page, 'two', false)
  // Taken out with the keyboard, and back with undo.
  await page.locator('#root .ed-erd').nth(1).click({ position: { x: 3, y: 3 }, force: true }).catch(() => {})
  if (await page.locator('.erd-page').count()) await done(page)
  const both = (await stored(page)).body
  await page.locator('#root .ProseMirror').first().evaluate(el => { const ed = (el as any).editor; let at = -1; ed.state.doc.descendants((n: any, p: number) => { if (n.type.name === 'erd') at = p }); ed.chain().focus().setNodeSelection(at).run() })
  // The editor takes the focus a frame later. Until then it is on the diagram's button, which keeps its keys.
  await expect.poll(() => prose(page).evaluate(el => (el.getRootNode() as ShadowRoot).activeElement === el)).toBe(true)
  await page.keyboard.press('Delete')
  await expect(page.locator('#root .erd-svg')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(page.locator('#root .erd-svg')).toHaveCount(2)
  await page.waitForTimeout(1500)
  expect((await stored(page)).body).toBe(both)
  // Left with the diagram open, right after a key: what was typed is kept.
  await open(page, 1); await drawn(page); await code(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type('\nlast { id int')
  const url = page.url()
  await page.waitForTimeout(200)
  await page.evaluate(() => { location.hash = '#/inbox' })
  await expect(page.locator('.erd-page')).toHaveCount(0)
  await page.waitForTimeout(800)
  await page.evaluate(u => { location.href = u }, url)
  await expect.poll(async () => (await stored(page, 1)).text).toContain('last { id int')
})
