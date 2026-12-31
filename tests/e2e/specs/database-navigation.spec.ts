import { readFileSync } from 'node:fs'
import { expect, test } from '../support/fixtures'
import { helper } from '../support/databaseHelper'

test('databases, caches and object storage are one page each, connected by the scan', async ({ app: page }) => {
  await helper(page)
  const nav = page.getByRole('complementary', { name: 'Sidebar' })
  await expect(nav.getByText('Data', { exact: true })).toBeVisible()
  for (const engine of ['MySQL', 'PostgreSQL', 'MongoDB', 'SQLite']) await expect(nav.getByText(engine, { exact: true })).toHaveCount(0)
  for (const [title, name] of [['Databases', 'shop-db'], ['Caches', 'shop-cache'], ['Object storage', 'shop-files']]) {
    await nav.getByText(title, { exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByRole('heading', { level: 3 })).toHaveText([name])
  }

  // A stopped container is offered, not connected.
  await nav.getByText('Databases', { exact: true }).click()
  await page.getByRole('button', { name: 'Show stopped containers' }).click()
  await expect(page.getByText('old-db')).toBeVisible()

  // Credentials stay hidden until asked for.
  await page.getByRole('button', { name: 'Actions for shop-db' }).click()
  await page.getByRole('menuitem', { name: 'View credentials' }).click()
  const credentials = page.getByRole('dialog', { name: 'Credentials' })
  await expect(credentials.getByText('5499', { exact: true })).toBeVisible()
  await expect(credentials.getByText('pa55word')).toHaveCount(0)
  await credentials.getByRole('button', { name: 'Show secrets' }).click()
  await expect(credentials.getByText('postgresql://app:pa55word@127.0.0.1:5499/shop', { exact: true })).toBeVisible()
  await credentials.getByRole('button', { name: 'Done' }).click()

  // Removed by hand, the next scan leaves it out.
  await page.getByRole('button', { name: 'Actions for shop-db' }).click()
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).last().click()
  await expect(page.getByText('No databases yet')).toBeVisible()
  await page.getByRole('button', { name: 'Scanning' }).click()
  await page.getByRole('menuitem', { name: 'Scan this computer again' }).click()
  await expect(page.getByText('Not connected')).toBeVisible()
  await expect(page.getByRole('heading', { level: 3, name: 'shop-db' })).toHaveCount(0)
})

test('a connection is made from a URL, or from a SQLite file', async ({ app: page }) => {
  await helper(page)
  await page.evaluate(() => { location.hash = '#/databases/mysql' }) // where MySQL's own page was
  await expect(page.getByRole('heading', { level: 1, name: 'Databases' })).toBeVisible()
  await page.getByRole('button', { name: 'Add database' }).first().click()
  const form = page.getByRole('dialog', { name: 'Add a database' })
  await form.getByLabel('Paste a connection URL').fill('mysql://root:s%40fe@db.example.com:3307/app?ssl=true')
  await expect(form.getByLabel('Host')).toHaveValue('db.example.com')
  await expect(form.getByLabel('Port')).toHaveValue('3307')
  await expect(form.getByLabel('Password', { exact: false }).first()).toHaveValue('s@fe')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Add database' }).first().click()
  const again = page.getByRole('dialog').last()
  await again.getByRole('combobox', { name: 'Database engine' }).click()
  await page.getByRole('option', { name: 'SQLite' }).click()
  const dialog = page.getByRole('dialog', { name: 'Open SQLite file' }), open = dialog.getByRole('button', { name: 'Open file' })
  await expect(open).toBeDisabled()
  await dialog.getByRole('button', { name: 'Select file' }).click()
  await expect(dialog.getByText('প্রজেক্ট demo.sqlite')).toBeVisible()
  await expect(open).toBeEnabled()
  const change = dialog.getByRole('button', { name: 'Change file' })
  await change.click()
  await expect(dialog.getByText('প্রজেক্ট demo.sqlite')).toBeVisible()
  await change.click()
  await expect(dialog.getByText('new.db')).toBeVisible()
})

test('without the helper the page says how to get it, from anywhere, and notices when it is there', async ({ app: page }) => {
  const { version } = JSON.parse(readFileSync('packages/devflow-chrome-mcp/package.json', 'utf8'))
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      if (message.type !== 'devflow:db') return send(message, ...rest)
      if (!(window as any).__helper) return Promise.resolve({ ok: true, failure: { code: 'no-helper', message: 'DevFlow’s helper isn’t installed on this computer.' } })
      return Promise.resolve({ ok: true, result: { version: '0.7.0', engines: ['postgres', 'redis', 's3'], servers: [] } })
    }
  })
  await page.evaluate(() => { location.hash = '#/databases' })
  await page.reload()
  await expect(page.getByText(new RegExp(`^npx -y devflow-chrome-mcp@${version.replaceAll('.', '\\.')} install --no-claude`))).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get the desktop app' })).toBeVisible({ visible: /Linux/.test(await page.evaluate(() => navigator.userAgent)) })
  if (process.env.OUT) for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.OUT}/setup-${theme}-${width}.png` })
  }
  await page.evaluate(() => { (window as any).__helper = true })
  await expect(page.getByText('No databases yet')).toBeVisible({ timeout: 10_000 })
})

test('long table names fade in the tree without a sideways scroll, and rows show up together with their boxes', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    const later = (ms: number, result: unknown) => new Promise(done => setTimeout(() => done({ ok: true, result }), ms))
    const column = (name: string) => ({ name, type: 'number', rawType: 'int', nullable: false, default: null, primary: name === 'id', auto: false, comment: '' })
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' ? message.request.op : ''
      if (op === 'tables') return later(0, { tables: ['a_table_with_a_name_far_too_long_for_the_tree', 'hours'].map(name => ({ schema: 'public', name, kind: 'table', rows: 2, size: 1 })) })
      if (op === 'rows') return later(0, { columns: [{ name: 'id', type: 'number' }, { name: 'day', type: 'number' }], rows: [['1', '1'], ['2', '2']], total: 2, approximate: false, cut: [] })
      if (op === 'structure') return later(1200, { columns: [column('id'), column('day')], indexes: [], foreignKeys: [], checks: [], triggers: [], ddl: '' })
      if (op === 'schema') return later(0, { tables: [] })
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.evaluate(() => { location.hash = '#/databases' })
  await expect(page.getByRole('heading', { level: 3, name: 'shop-db' })).toBeVisible()
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  await page.evaluate(to => { location.hash = to }, `#/databases/${id}?db=shop&schema=public&table=hours`)

  const tree = page.getByRole('navigation', { name: 'Databases' }), long = tree.getByText('a_table_with_a_name')
  await expect(long).toBeVisible()
  expect(await tree.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(await long.evaluate(el => getComputedStyle(el).maskImage)).toContain('gradient')
  expect(await tree.getByText('hours').evaluate(el => getComputedStyle(el).maskImage)).toBe('none')
  await long.hover()
  await expect(page.getByRole('tooltip', { includeHidden: true })).toHaveText('a_table_with_a_name_far_too_long_for_the_tree')

  // The moment the first row is there, so is its box. Until then it is a skeleton.
  const first = await page.waitForFunction(() => { const row = document.querySelector('.load:not(.skel) .db-table tbody tr'); return row && { boxes: row.querySelectorAll('.db-check').length, cells: row.children.length } })
  expect(await first.jsonValue()).toEqual({ boxes: 1, cells: 4 })
  await expect(page.getByRole('checkbox', { name: 'Select row 1' })).toBeEnabled()
  await page.screenshot({ path: 'build/test-results/db-tree.png' })

  // The database folds shut and open again, its height easing, by its button and, once it is what is open, by its name.
  const fold = tree.locator('.fold'), tall = () => fold.evaluate(el => el.getBoundingClientRect().height)
  const full = await tall()
  const heights = await fold.evaluate(async el => {
    el.closest('li')!.querySelector<HTMLElement>('.fold-toggle')!.click()
    const seen: number[] = []
    for (let i = 0; i < 60; i++) { await new Promise(requestAnimationFrame); seen.push(el.getBoundingClientRect().height) }
    return seen
  })
  expect(heights.some(h => h > 1 && h < full - 1)).toBe(true)
  await expect.poll(tall).toBe(0)
  await tree.getByRole('button', { name: 'Expand shop' }).click()
  await expect.poll(tall).toBe(full)
  await tree.getByRole('link', { name: 'shop' }).click()
  await expect(page).toHaveURL(/db=shop$/)
  await expect.poll(tall).toBe(full)
  await tree.getByRole('link', { name: 'shop' }).click()
  await expect.poll(tall).toBe(0)

  // Back to every database, and a new one, from inside one.
  await tree.getByRole('button', { name: 'New database' }).click()
  await expect(page.getByRole('dialog', { name: 'New database' })).toBeVisible()
  await page.keyboard.press('Escape')
  await tree.getByRole('link', { name: 'All databases' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Databases' })).toBeVisible()
  await page.screenshot({ path: 'build/test-results/db-all.png' })
})

test('a server in Docker says when its container is stopped or gone, or Docker is off, and starts it', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime), w = window as any
    w.docker = sessionStorage.getItem('docker') ?? 'running'
    ;(chrome.runtime as any).sendMessage = async (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' ? message.request.op : ''
      if (op === 'docker') { w.docker = 'running'; return { ok: true, result: {} } }
      if (op === 'discover') {
        const { result } = await send(message, ...rest) as any
        const servers = result.servers.filter((s: any) => s.container === 'shop-db').map((s: any) => ({ ...s, running: w.docker === 'running' }))
        return { ok: true, result: { servers: w.docker === 'off' || w.docker === 'gone' ? [] : servers, docker: w.docker === 'off' ? 'off' : 'on' } }
      }
      if ((op === 'databases' || op === 'test') && w.docker !== 'running') return { ok: true, failure: { code: 'failed', message: 'Nothing is listening on 127.0.0.1:5499. Is the server running?' } }
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.evaluate(() => { location.hash = '#/databases' })
  await expect(page.getByRole('heading', { level: 3, name: 'shop-db' })).toBeVisible()
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  for (const [state, card, title] of [['off', 'Docker isn’t running', 'Docker isn’t running'], ['gone', 'Container not found', 'Its container is gone'], ['stopped', 'Container stopped', 'Its container is stopped']]) {
    await page.evaluate(s => { sessionStorage.setItem('docker', s); location.hash = '#/databases' }, state)
    await page.reload()
    await expect(page.locator('.db-card').getByText(card)).toBeVisible({ timeout: 20_000 })
    await page.evaluate(to => { location.hash = to }, `#/databases/${id}`)
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `build/test-results/db-docker-${state}.png` })
  }
  await page.getByRole('button', { name: 'Start container' }).click()
  await expect(page.getByRole('navigation', { name: 'Databases' }).getByText('shop', { exact: true })).toBeVisible()
})

test('a server that can’t be connected to says so, with the page to itself', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => message?.type === 'devflow:db' && message.request.op === 'databases'
      ? Promise.resolve({ ok: true, failure: { code: 'auth', message: 'This server needs a password.' } }) : send(message, ...rest)
  })
  await page.reload()
  await page.evaluate(() => { location.hash = '#/databases' })
  await expect(page.getByRole('heading', { level: 3, name: 'shop-db' })).toBeVisible()
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  await page.evaluate(to => { location.hash = to }, `#/databases/${id}`)
  await expect(page.getByText('Can’t connect to this server')).toBeVisible()
  // Nothing to choose from: the message has the page.
  await expect(page.getByRole('navigation', { name: 'Databases' })).toHaveCount(0)
  await page.screenshot({ path: 'build/test-results/db-failed.png', animations: 'disabled' })
})

test('a database’s name, views and table tools share one bar, and wrap whole when there is no room', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message?.type === 'devflow:db' && message.request.op === 'tables'
        ? Promise.resolve({ ok: true, result: { tables: ['public.orders', 'public.users', 'audit.events'].map((n, i) => ({ schema: n.split('.')[0], name: n.split('.')[1], kind: 'table', rows: 20 * i, size: 9000 })) } }) : send(message, ...rest)
  })
  await page.reload()
  await page.evaluate(() => { location.hash = '#/databases' })
  await expect(page.getByRole('heading', { level: 3, name: 'shop-db' })).toBeVisible()
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.evaluate(to => { location.hash = to }, `#/databases/${id}?db=shop`)

  const bar = page.locator('.dbx-head'), make = bar.getByRole('button', { name: 'New table' })
  await expect(make).toBeVisible()
  const middle = async (l: ReturnType<typeof page.locator>) => { const b = (await l.boundingBox())!; return b.y + b.height / 2 }
  for (const part of [make, bar.getByRole('combobox', { name: 'Sort by' }), bar.getByRole('button', { name: 'Actions for shop' })]) await expect.poll(async () => Math.abs(await middle(part) - await middle(bar.getByRole('heading')))).toBeLessThan(3) // once it has settled
  await page.screenshot({ path: 'build/test-results/db-bar-1440.png' })
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(make).toBeInViewport()
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `build/test-results/db-bar-${width}.png` })
  }
  await page.setViewportSize({ width: 1440, height: 800 })

  // A filter works from the bar, and what it picked is listed over the rows.
  await bar.getByRole('combobox', { name: 'Filter by Schema' }).click()
  await page.getByRole('option', { name: /audit/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('list', { name: 'Active filters' })).toContainText('audit')
  await page.screenshot({ path: 'build/test-results/db-bar-filter.png' })
  // Another view has no such tools; coming back brings them again.
  await bar.getByText('Code', { exact: true }).click()
  await expect(make).toHaveCount(0)
  await bar.getByText('Tables', { exact: true }).click()
  await expect(make).toBeVisible()
})
