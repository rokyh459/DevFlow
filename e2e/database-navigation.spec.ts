import { mkdirSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

/** The pages with a stand-in for the helper: what it would find, and every request it got. */
async function helper(page: Page) {
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime), files = ['C:/data/প্রজেক্ট demo.sqlite', null, 'C:/data/new.db']
    const servers = [
      { engine: 'postgres', host: '127.0.0.1', port: 5499, version: '17', label: 'shop-db', source: 'docker', container: 'shop-db', running: true, user: 'app', password: 'pa55word', database: 'shop' },
      { engine: 'mysql', host: '127.0.0.1', port: 3306, version: '8', label: 'old-db', source: 'docker', container: 'old-db', running: false, user: 'root', password: '', database: '' },
      { engine: 'redis', host: '127.0.0.1', port: 6399, version: '7', label: 'shop-cache', source: 'docker', container: 'shop-cache', running: true, user: '', password: '', database: '' },
      { engine: 's3', host: '127.0.0.1', port: 9099, version: '', label: 'shop-files', source: 'docker', container: 'shop-files', running: true, user: 'key', password: 'secret', database: 'us-east-1' },
    ]
    const answers: Record<string, (r: any) => unknown> = {
      secretKey: () => ({ key: btoa('k'.repeat(32)) }), ping: () => ({ version: '0.5.0', engines: ['mysql', 'mariadb', 'postgres', 'sqlite', 'mongodb', 'redis', 's3'] }), discover: () => ({ servers }), test: () => ({ version: '1.0' }),
      pickSqliteFile: () => ({ path: files.shift() }), databases: () => ({ databases: [{ name: 'shop', size: 1, tables: 0, encoding: 'UTF8', system: false }] }), 's3.buckets': () => ({ buckets: [] }),
    }
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message.type === 'devflow:db' ? Promise.resolve({ ok: true, result: answers[message.request.op]?.(message.request) ?? {} }) : send(message, ...rest)
  })
  await page.reload()
}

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
  let tag = 'v0.26.9'
  await page.route('https://api.github.com/repos/rokyh459/DevFlow/releases/latest', route => route.fulfill({ json: { tag_name: tag, html_url: 'https://example.com/release', assets: [{ name: 'DevFlow_amd64.AppImage' }] } }))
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
  // The app is offered once a release of it brings the helper.
  await expect(page.getByRole('button', { name: 'Get the desktop app' })).toHaveCount(0)
  tag = 'v0.27.0'
  await page.reload()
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
  await page.screenshot({ path: 'test-results/db-tree.png' })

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
  await page.screenshot({ path: 'test-results/db-all.png' })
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
    await page.screenshot({ path: `test-results/db-docker-${state}.png` })
  }
  await page.getByRole('button', { name: 'Start container' }).click()
  await expect(page.getByRole('navigation', { name: 'Databases' }).getByText('shop', { exact: true })).toBeVisible()
})

test('a server that can’t be connected to says so, and its tree doesn’t go on loading', async ({ app: page }) => {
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
  const tree = page.getByRole('navigation', { name: 'Databases' })
  await expect(tree.getByText('Not connected')).toBeVisible()
  await expect(tree.locator('.skel')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/db-failed.png' })
})

test('a project holds the connections it uses, picked from what is there or connected new', async ({ app: page }) => {
  const shoot = async (name: string) => {
    const dir = process.env.OUT; if (!dir) return
    mkdirSync(dir, { recursive: true })
    for (const scheme of ['dark', 'light'] as const) for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(500)
      await page.screenshot({ path: `${dir}/data-${name}-${scheme}-${width}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300)
  }
  await helper(page)
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tab = page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  await tab.click()
  await expect(page.getByText('No data in this project yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pick from connected' })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => page.locator('.empty').evaluate(el => [...el.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= el.getBoundingClientRect().right))).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await shoot('empty')

  // Picked from what the scan connected.
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  const pick = page.getByRole('dialog', { name: 'Data in Shop' })
  await expect(pick.getByRole('checkbox')).toHaveCount(3)
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  for (const name of ['shop-db', 'shop-files']) await pick.getByRole('listitem').filter({ hasText: name }).click()
  await shoot('pick')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(pick).toHaveCount(0)
  // The only database on the server is chosen by itself.
  await expect(cards).toHaveText(['shop', 'shop-files'])
  await expect(tab).toContainText('2')

  // Connected new: it is in the project at once.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Cache' }).click()
  const form = page.getByRole('dialog', { name: 'Add a cache' })
  await form.getByRole('button', { name: 'Options' }).click(); await form.getByLabel('Name').fill('sessions'); await form.getByLabel('Host').fill('cache.example.com')
  await form.getByRole('button', { name: 'Connect' }).click()
  await expect(cards).toHaveText(['shop', 'sessions', 'shop-files'])
  await shoot('full')

  // Taken out, the connection stays; from its own page it goes back in. All of it is there after a reload.
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['sessions', 'shop-files'])
  await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Databases', { exact: true }).click()
  await page.getByRole('button', { name: 'Actions for shop-db' }).click()
  await page.getByRole('menuitem', { name: 'Projects…' }).click()
  const projects = page.getByRole('dialog', { name: 'Projects with shop-db' })
  await projects.getByRole('listitem').filter({ hasText: 'Shop' }).click(); await projects.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.db-card .db-source')).toContainText('Shop')
  await shoot('card')
  await page.goBack(); await page.reload()
  await expect(cards).toHaveText(['shop-db', 'sessions', 'shop-files'])
  // Put in from there, nothing says which database: it asks, on its card and at its address, and never shows the whole server.
  await expect(page.locator('.db-card').first()).toContainText('Choose a database')
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  await page.evaluate(id => { location.hash = `${location.hash}/${id}` }, id)
  await expect(page.getByText('Which database does this project use?')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Databases' })).toHaveCount(0)
  await page.getByRole('link', { name: 'All connections' }).click()
  await page.getByRole('button', { name: 'Choose a database of shop-db' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'sessions', 'shop-files'])
  await page.getByRole('link', { name: 'Open shop', exact: true }).click()
  await expect(page).toHaveURL(/#\/projects\/[^/]+\/data\/[^/?]+\?db=shop$/)
})

test('a project can use single databases of a server, each a card that opens it', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' && message.request.op
      if (op === 'databases') return Promise.resolve({ ok: true, result: { databases: ['shop', 'audit', 'reports', 'template1'].map(name => ({ name, size: 1, tables: 0, encoding: 'UTF8', system: name === 'template1' })) } })
      if (op === 'tables') return Promise.resolve({ ok: true, result: { tables: [{ schema: 'public', name: 'orders', kind: 'table', rows: 1, size: 1 }] } })
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tab = page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  await tab.click()
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  const pick = page.getByRole('dialog', { name: 'Data in Shop' }), databases = pick.getByRole('group', { name: 'Databases' }), chosen = databases.locator('[aria-pressed=true]')
  await expect(databases).toHaveCount(0)
  await pick.getByRole('listitem').filter({ hasText: 'shop-db' }).click()
  await expect(databases).toBeVisible()
  await expect(chosen).toHaveCount(0)
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  const shoot = async (name: string) => {
    if (!process.env.OUT) return
    mkdirSync(process.env.OUT, { recursive: true })
    for (const scheme of ['dark', 'light'] as const) for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(500)
      await page.screenshot({ path: `${process.env.OUT}/one-${name}-${scheme}-${width}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300)
  }
  await expect(databases.getByRole('button')).toHaveText(['shop', 'audit', 'reports'])
  await databases.getByRole('button', { name: 'shop' }).click(); await databases.getByRole('button', { name: 'audit' }).click()
  await expect(chosen).toHaveText(['shop', 'audit'])
  await shoot('pick')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'audit'])
  await expect(tab).toContainText('2')
  await expect(page.locator('.db-card').first()).toContainText('1 table')
  await shoot('cards')

  // One is taken out, and the menu chooses again.
  await page.getByRole('button', { name: 'Actions for audit' }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['shop'])
  await page.getByRole('button', { name: 'Actions for shop' }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await expect(chosen).toHaveText(['shop'])
  await expect(pick.getByRole('group', { name: 'Connect new' })).toHaveCount(0)
  await databases.getByRole('button', { name: 'reports' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports'])

  // Connected new with a URL that names one.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Database', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add a database' })
  await form.getByLabel('Paste a connection URL').fill('mysql://root:x@db.example.com:3307/billing')
  await expect(form.getByText('The one this project uses.')).toBeVisible()
  await shoot('form')
  await form.getByRole('button', { name: 'Options' }).click()
  await expect(form.getByRole('combobox', { name: 'Encryption' })).toBeVisible()
  await shoot('form-open')
  await form.getByRole('button', { name: 'Connect' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing'])

  // Without a name, it is asked for next.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Database', exact: true }).click()
  await form.getByLabel('Host').fill('nameless.example.com')
  await form.getByRole('button', { name: 'Connect' }).click()
  await databases.getByRole('button', { name: 'audit' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing', 'audit'])
  await page.getByRole('button', { name: 'Actions for audit' }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing'])

  // Or from the window that picks: what is connected shows up there, ticked, and what was being picked stays.
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  await pick.getByRole('listitem').filter({ hasText: 'shop-files' }).click()
  await pick.getByRole('button', { name: 'Redis cache' }).click()
  const cache = page.getByRole('dialog', { name: 'Add a cache' })
  await cache.getByLabel('Host').fill('eu1-lasting-heron-12345.upstash.io')
  await cache.getByRole('button', { name: 'Connect' }).click()
  await expect(cache).toHaveCount(0)
  await expect(pick.getByRole('checkbox', { name: 'eu1-lasting-heron-12345' })).toBeChecked()
  await expect(pick.getByRole('checkbox', { name: 'shop-files' })).toBeChecked()
  await shoot('new')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing', 'eu1-lasting-heron-12345', 'shop-files'])
  await page.reload()
  await page.getByRole('link', { name: 'Open reports' }).click()
  await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+db=reports/)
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
  await page.screenshot({ path: 'test-results/db-bar-1440.png' })
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(make).toBeInViewport()
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `test-results/db-bar-${width}.png` })
  }
  await page.setViewportSize({ width: 1440, height: 800 })

  // A filter works from the bar, and what it picked is listed over the rows.
  await bar.getByRole('combobox', { name: 'Filter by Schema' }).click()
  await page.getByRole('option', { name: /audit/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('list', { name: 'Active filters' })).toContainText('audit')
  await page.screenshot({ path: 'test-results/db-bar-filter.png' })
  // Another view has no such tools; coming back brings them again.
  await bar.getByText('Code', { exact: true }).click()
  await expect(make).toHaveCount(0)
  await bar.getByText('Tables', { exact: true }).click()
  await expect(make).toBeVisible()
})

test('a database opened from a project stays in the project, with only the databases it uses', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' && message.request.op, answer = (result: unknown) => Promise.resolve({ ok: true, result })
      const names = ['shop', 'audit', 'reports', 'template1']
      if (op === 'databases') return answer({ databases: names.map(name => ({ name, size: 1, tables: 0, encoding: 'UTF8', system: name === 'template1' })) })
      if (op === 'rows') return answer({ columns: [{ name: 'id', type: 'int4' }], rows: [['7']], total: 1, approximate: false, cut: [] })
      if (op === 'structure') return answer({ columns: [{ name: 'id', type: 'int4', nullable: false, default: null, primary: true, auto: false, comment: '' }], indexes: [] })
      if (op === 'schema') return answer({ tables: [] })
      if (op === 'redis.info') return answer({ sections: {}, keys: { 0: 1 }, databases: 16, slow: [] })
      if (op === 'redis.scan') return answer({ cursor: '0', keys: [{ key: 'greeting', type: 'string', ttl: -1 }] })
      if (op === 'redis.value') return answer({ type: 'string', ttl: -1, memory: 1, encoding: null, length: 5, text: 'hello' })
      if (op === 'tables') return answer({ tables: ['orders', 'refunds'].map(name => ({ schema: 'public', name, kind: 'table', rows: 1, size: 1 })) })
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tabs = page.getByRole('navigation', { name: 'Project' }), tab = tabs.getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  const tree = page.getByRole('navigation', { name: 'Databases' }), names = tree.locator('.dbx-list > li > .dbx-row .dbx-name')
  const pick = page.getByRole('dialog', { name: 'Data in Shop' }), choice = pick.getByRole('group', { name: 'Databases' })
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/inside-${name}.png` }) }
  await tab.click()
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  for (const name of ['shop-db', 'shop-cache', 'shop-files']) await pick.getByRole('listitem').filter({ hasText: name }).click()
  await choice.getByRole('button', { name: 'shop', exact: true }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'shop-cache', 'shop-files'])

  // One database: the project's tabs stay, and the others on its server aren't there, nor what is about the whole server.
  await page.getByRole('link', { name: 'Open shop', exact: true }).click()
  await expect(page).toHaveURL(/#\/projects\/[^/]+\/data\/[^/?]+\?db=shop$/)
  await expect(tab).toHaveAttribute('aria-current', 'page')
  await expect(names).toHaveText(['shop'])
  await expect(tree.getByText('All databases')).toHaveCount(0)
  await expect(tree.getByText(/system database/)).toHaveCount(0)
  await shot('one')
  await page.getByRole('button', { name: 'Server actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit connection' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /New database|Activity/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).not.toBeInViewport()
  await shot('one-390')
  await page.setViewportSize({ width: 1280, height: 800 })

  // Its tables open there too, also after a reload, and an address that names another database opens the project's own.
  await tree.getByRole('link', { name: 'refunds' }).click()
  await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+table=refunds/)
  await expect(page.getByRole('heading', { level: 2, name: 'refunds' })).toBeVisible()
  await page.reload()
  await expect(names).toHaveText(['shop'])
  await page.evaluate(() => { location.hash = location.hash.replace(/\?.*/, '?db=audit') })
  await expect(page.getByRole('heading', { level: 2, name: 'shop', exact: true })).toBeVisible()
  await expect(names).toHaveText(['shop'])

  // Back to what is connected, where a second one is chosen. One has to stay.
  await page.getByRole('navigation', { name: 'Breadcrumbs' }).getByRole('link', { name: 'Connections' }).click()
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await choice.getByRole('button', { name: 'reports' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('link', { name: 'Open reports' }).click()
  await expect(names).toHaveText(['shop', 'reports'])
  await tab.click()
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await choice.getByRole('button', { name: 'shop', exact: true }).click(); await choice.getByRole('button', { name: 'reports' }).click()
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  await choice.getByRole('button', { name: 'audit' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('link', { name: 'Open audit' }).click()
  await expect(names).toHaveText(['audit'])

  // A cache and storage open in the project as well; the page of all databases still has all of them.
  for (const name of ['shop-cache', 'shop-files']) {
    await tab.click()
    await page.getByRole('link', { name: `Open ${name}` }).click()
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
    await expect(page).toHaveURL(/#\/projects\/.+\/data\//)
    if (name !== 'shop-cache') continue
    await page.getByRole('link', { name: 'greeting' }).click()
    await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+key=greeting/)
    await shot('cache')
  }
  await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Databases', { exact: true }).click()
  await page.getByRole('link', { name: 'Open shop-db' }).click()
  await expect(page).toHaveURL(/#\/databases\//)
  await expect(names).toHaveText(['shop', 'audit', 'reports'])
})
