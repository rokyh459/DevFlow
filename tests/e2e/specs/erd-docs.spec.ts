import { readFileSync } from 'node:fs'
import { expect, settled, test } from '../support/fixtures'
import { OUT, shoot, code, text, stored, prose, create, insert, done, open, drawn } from '../support/erd'

if (OUT) test.setTimeout(150_000)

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
