import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect } from './fixtures'
import { shot, test } from './local'

/** A project's folder on this computer, with the real helper and real git. */
test.beforeEach(({ page }) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click())

const choose = async (page: Page, name: string) => {
  const picker = page.getByRole('dialog', { name: 'Folder of Shop' })
  await picker.getByRole('button', { name: /^code/ }).click()
  await shot(page, 'picker')
  await picker.getByRole('button', { name: new RegExp(`^${name}`) }).click()
  await picker.getByRole('button', { name: `Link ${name}` }).click()
  await expect(picker).toHaveCount(0)
}

test('a project without a GitHub repo works from its folder: changes, the editor, a task’s branch and worktree', async ({ page, home }) => {
  const shop = join(home, 'code/shop'), git = (...args: string[]) => execFileSync('git', args, { cwd: shop, env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' }, stdio: 'pipe' }).toString()
  git('init', '-q', '-b', 'main'); writeFileSync(join(shop, 'cart.ts'), 'export const total = 0\n'); git('add', '-A'); git('commit', '-qm', 'Start')
  writeFileSync(join(shop, 'cart.ts'), 'export const total = 1\n'); writeFileSync(join(shop, 'new file.md'), '# Notes\n')
  await shot(page, 'empty')
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'shop')

  const card = page.locator('.folder-card')
  await expect(card).toContainText('main'); await expect(card).toContainText('2 files changed')
  await expect(page.locator('.diff')).toContainText('export const total = 1')
  await expect(page.locator('.diff')).toContainText('new file.md')
  await shot(page, 'folder')
  await card.getByRole('button', { name: 'Open in VS Code' }).click()
  await expect.poll(() => existsSync(join(home, 'opened')) && readFileSync(join(home, 'opened'), 'utf8')).toBe(`${shop}|${shop}\n`)

  // A task starts on a branch of its own there, and is in progress from then on.
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Tasks' }).click()
  await page.getByPlaceholder(/Add a task/).first().fill('Pay by card'); await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /Pay by card/ }).first().click()
  const task = page.locator('.win', { hasText: 'Pay by card' }), act = async (name: string) => { await task.getByRole('button', { name: 'Task actions' }).click(); await page.getByRole('menuitem', { name }).click() }
  await act('Start its branch in the folder')
  await expect.poll(() => git('branch', '--show-current').trim()).toMatch(/-1-pay-by-card$/)
  await expect(task.locator('[data-key="status"]')).toContainText('In Progress')
  expect(readFileSync(join(shop, 'cart.ts'), 'utf8')).toContain('1') // what wasn't committed is still there
  git('switch', '-q', 'main')
  await act('Start it in a worktree')
  await expect(page.locator('.toast', { hasText: 'on its own branch' }).or(page.getByText(/on its own branch/)).first()).toBeVisible()
  expect(git('worktree', 'list')).toMatch(/shop\.worktrees\/.*-1-pay-by-card/)
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await expect(page.locator('.section', { hasText: 'Worktrees' })).toContainText('pay-by-card')
  await shot(page, 'worktrees')

  await card.getByRole('button', { name: 'Folder actions' }).click()
  await page.getByRole('menuitem', { name: 'Unlink the folder' }).click()
  await expect(page.getByRole('button', { name: 'Choose folder' })).toBeVisible()
  expect(JSON.parse(readFileSync(join(home, '.devflow/folders.json'), 'utf8'))).toEqual([])
  expect(existsSync(join(shop, 'cart.ts'))).toBe(true)
})

test('a folder without git is linked too, and one that goes away says so', async ({ page, home }) => {
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'plain')
  await expect(page.locator('.folder-card')).toContainText('plain')
  await expect(page.getByText('Nothing to run here')).toBeVisible() // no changes to show, so what it runs comes first
  await page.getByRole('radio', { name: 'Changes' }).or(page.getByRole('button', { name: 'Changes', exact: true })).click()
  await expect(page.getByText('Git doesn’t follow this folder')).toBeVisible()
  await shot(page, 'plain')
  rmSync(join(home, 'code/plain'), { recursive: true })
  await page.getByRole('button', { name: 'Read the folder again' }).click()
  await expect(page.getByText('isn’t there any more')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Choose folder' })).toBeVisible()
})

test('scripts are started, read along with and stopped, also after DevFlow is loaded again', async ({ page, home }) => {
  const plain = join(home, 'code/plain')
  writeFileSync(join(plain, 'package.json'), JSON.stringify({ name: 'plain', scripts: { dev: 'node server.mjs', build: 'node -e "console.log(41 + 1); process.exit(2)"', ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`task-${i}`, 'true'])) } }))
  writeFileSync(join(plain, 'server.mjs'), "import http from 'node:http'; const s = http.createServer((q, r) => { console.log('asked for ' + q.url); r.end('hi') }).listen(0, '127.0.0.1', () => console.log('on http://localhost:' + s.address().port))")
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'plain')
  await page.getByRole('button', { name: 'Start dev' }).click()
  const dev = page.locator('.service', { hasText: 'node server.mjs' }), port = dev.getByRole('link')
  await expect(dev).toContainText('Running')
  await expect(port).toHaveText(/^:\d+$/)
  // The view's button says how many run, and no heading says "Scripts" again. The search looks through all of them.
  await expect(page.getByRole('button', { name: 'Services 1 running' })).toBeVisible()
  await expect(page.locator('.folder-page h2')).toHaveText(['plain'])
  await page.getByLabel('Find a script').fill('task-1')
  await expect(page.locator('.service')).toHaveCount(3)
  await page.getByLabel('Find a script').fill('nothing')
  await page.getByRole('button', { name: 'Clear the search' }).click()
  await expect(page.locator('.service', { hasText: 'node server.mjs' })).toBeVisible()

  await dev.getByRole('button', { name: 'Log of dev' }).click()
  const log = page.locator('.win', { hasText: 'Log of dev' })
  await expect(log.locator('pre')).toContainText('on http://localhost:')
  let address = (await port.getAttribute('href'))!
  expect(await (await fetch(`${address}/cart`)).text()).toBe('hi')
  await expect(log.locator('pre')).toContainText('asked for /cart')
  await expect(log.locator('pre').getByRole('link', { name: address })).toHaveAttribute('href', address)
  await shot(page, 'log')
  // Only the lines with it; and what is cleared stays away.
  await log.getByLabel('Find in the log').fill('CART')
  await expect(log.locator('.log-line')).toHaveText([/asked for \/cart/])
  await log.getByRole('button', { name: 'Clear search' }).click()
  await log.getByRole('button', { name: 'Clear what is shown' }).click()
  await expect(log.locator('pre')).toHaveText('Cleared. What it says from now on comes here.')
  await fetch(`${address}/pay`)
  await expect(log.locator('.log-line')).toHaveText([/asked for \/pay/])
  // Stopped and started from here: it is another log then.
  await log.getByRole('button', { name: 'Stop' }).click()
  await expect(log.getByText('Stopped', { exact: true })).toBeVisible()
  await log.getByRole('button', { name: 'Start' }).click()
  await expect(log.getByText('Running', { exact: true })).toBeVisible()
  await expect(log.locator('pre')).toContainText('on http://localhost:'); await expect(log.locator('pre')).not.toContainText('/pay')
  await log.getByRole('button', { name: 'Restart' }).click()
  await expect(log.getByRole('button', { name: 'Restart' })).toBeEnabled()
  await log.getByRole('button', { name: 'Close' }).click()
  await expect(port).toHaveText(/^:\d+$/)
  address = (await port.getAttribute('href'))!

  await page.getByRole('button', { name: 'Show the other scripts' }).click()
  await page.getByRole('button', { name: 'Start build' }).click()
  await expect(page.locator('.service', { hasText: 'build' })).toContainText('Failed (2)')
  await shot(page, 'services')

  await page.reload()
  // Until the page has filled in, a picture of it as it was lies on top.
  await expect(page.locator('#snapshot')).toHaveCount(0)
  await expect(dev).toContainText('Running')
  await page.getByRole('button', { name: 'Stop dev' }).click()
  await expect(dev).toContainText('Stopped')
  expect(await fetch(address).then(() => 'up', () => 'down')).toBe('down')
})

test('the folder is found by typing: a name, a path, and with the keys', async ({ page, home }) => {
  for (const name of ['dev-flow', 'my-dev', 'devil/inner', 'notes', '.hidden/deep', ...Array.from({ length: 20 }, (_, i) => `other-${i}`)]) mkdirSync(join(home, 'code', name), { recursive: true })
  await page.getByRole('button', { name: 'Choose folder' }).click()
  const picker = page.getByRole('dialog', { name: 'Folder of Shop' }), box = picker.getByLabel('Folder', { exact: true }), rows = picker.locator('.folder-list button > span:first-of-type')
  const link = picker.getByRole('button', { name: /^Link/ })
  await picker.getByRole('button', { name: /^code/ }).click()
  await expect(box).toHaveValue(join(home, 'code')); await expect(box).toBeFocused()
  const tall = (await picker.boundingBox())!.height
  // On from the path that is there.
  await page.keyboard.press('End'); await page.keyboard.type('/dev')
  await expect(rows).toHaveText(['dev-flow', 'devil', 'my-dev'])
  await expect(link).toBeDisabled() // half a name is no folder
  expect((await picker.boundingBox())!.height).toBe(tall)
  await shot(page, 'picker-search')
  // Further down: that folder is listed by itself. And back up.
  await page.keyboard.type('il/')
  await expect(rows).toHaveText(['inner'])
  await expect(link).toHaveText('Link devil')
  await box.fill(join(home, 'co'))
  await expect(rows).toHaveText(['code'])
  await page.keyboard.press('Enter')
  await expect(box).toHaveValue(join(home, 'code'))
  // Only a name.
  await box.fill('zzz')
  await expect(picker).toContainText('No folder here matches “zzz”')
  await shot(page, 'picker-none')
  await box.fill('dev')
  await expect(rows).toHaveCount(3)
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
  await expect(picker.getByRole('button', { name: /^devil/ })).toBeFocused()
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp')
  await expect(box).toBeFocused()
  // A hidden one by its whole name.
  for (const name of ['.hidden', join(home, 'code/.hidden')]) {
    await box.fill(name); await page.keyboard.press('Enter')
    await expect(rows).toHaveText(['deep'])
    await expect(box).toHaveValue(join(home, 'code/.hidden'))
    await box.fill(join(home, 'code')); await page.keyboard.press('Enter')
    await expect(rows.first()).toHaveText('dev-flow')
  }
  await box.fill(join(home, 'code/dev-flow'))
  await link.click()
  await expect(picker).toHaveCount(0)
  await expect(page.locator('.folder-card, .folder-page')).toContainText(['dev-flow'])
})

test('the branch is switched from the folder, and never over changes', async ({ page, home }) => {
  const shop = join(home, 'code/shop'), git = (...args: string[]) => execFileSync('git', args, { cwd: shop, env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' }, stdio: 'pipe' }).toString()
  git('init', '-q', '-b', 'main'); writeFileSync(join(shop, 'cart.ts'), '1\n'); git('add', '-A'); git('commit', '-qm', 'Start')
  git('switch', '-qc', 'pay'); writeFileSync(join(shop, 'cart.ts'), '2\n'); git('commit', '-qam', 'Pay'); git('switch', '-q', 'main')
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'shop')
  const branch = page.locator('.folder-branch'), pick = async (name: string) => { await branch.click(); await page.getByRole('option', { name }).click() }
  await expect(branch).toContainText('main')
  await branch.click(); await expect(page.getByRole('option', { name: /pay/ })).toBeVisible()
  await shot(page, 'branches'); await page.keyboard.press('Escape')
  await pick('pay')
  await expect(branch).toContainText('pay'); expect(git('branch', '--show-current').trim()).toBe('pay')
  writeFileSync(join(shop, 'cart.ts'), 'mine\n')
  await pick('main')
  await expect(page.locator('.toast', { hasText: 'cart.ts' })).toContainText('Commit or stash your changes first')
  expect(git('branch', '--show-current').trim()).toBe('pay'); expect(readFileSync(join(shop, 'cart.ts'), 'utf8')).toBe('mine\n')
  await pick('New branch…')
  const form = page.getByRole('dialog', { name: 'New branch' })
  await form.getByLabel('Name').fill('main'); await form.getByRole('button', { name: 'Create branch' }).click()
  await expect(form.getByRole('alert')).toContainText('already')
  await form.getByLabel('Name').fill('try it'); await form.getByRole('button', { name: 'Create branch' }).click()
  await expect(form).toHaveCount(0)
  await expect(branch).toContainText('try-it'); await expect(page.locator('.folder-card')).toContainText('1 file changed')
})

test('a folder from GitHub connects the project, and says when it is from another repo', async ({ page, home, github }) => {
  const shop = join(home, 'code/shop'), git = (...args: string[]) => execFileSync('git', args, { cwd: shop, stdio: 'pipe' })
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  git('init', '-q', '-b', 'a-rather-long-branch-name/for-the-payment-page'); git('remote', 'add', 'origin', 'https://github.com/octo/shop.git')
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'shop')
  await shot(page, 'connect')
  // A long branch name leaves the buttons in the card on a phone too.
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(async () => { const card = (await page.locator('.folder-card').boundingBox())!, tools = (await page.locator('.folder-tools').boundingBox())!; return card.x + card.width - tools.x - tools.width }).toBeGreaterThan(12)
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.getByRole('button', { name: 'Connect repo' }).click()
  await expect(page.getByRole('button', { name: 'Connect repo' })).toHaveCount(0)
  await expect(page.locator('.folder-other')).toHaveCount(0)
  git('remote', 'set-url', 'origin', 'https://github.com/octo/other.git')
  await page.getByRole('button', { name: 'Read the folder again' }).click()
  await expect(page.locator('.folder-other')).toHaveText('This folder is from octo/other, not octo/shop.')
  await shot(page, 'other')
})

test('the map shows what a folder’s code is tied to, what looks wrong, its routes, and what a branch changes', async ({ page, home }) => {
  const shop = join(home, 'code/shop'), git = (...args: string[]) => execFileSync('git', args, { cwd: shop, env: { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' }, stdio: 'pipe' }).toString()
  const write = (files: Record<string, string>) => { for (const [name, text] of Object.entries(files)) { mkdirSync(join(shop, name, '..'), { recursive: true }); writeFileSync(join(shop, name), text) } }
  write({
    'package.json': '{"name":"shop","dependencies":{"next":"15.0.0","react":"19.0.0"}}', 'src/app/page.tsx': "import { Cart } from '../ui/Cart'\nexport default Cart", 'src/app/api/orders/route.ts': "import { all } from '../../../core/orders'\nexport const GET = () => Response.json(all())",
    'src/ui/Cart.tsx': "import { all } from '../core/orders'\nexport const Cart = () => { void fetch('/api/orders'); return all() }", 'src/ui/Old.tsx': 'export const Old = 1',
    'src/core/orders.ts': "import { price } from './prices'\nexport const all = () => price()", 'src/core/prices.ts': "import { all } from './orders'\nexport const price = () => all()",
  })
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'Start')
  await page.getByRole('button', { name: 'Choose folder' }).click()
  await choose(page, 'shop')
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  const stage = page.locator('.map-stage')
  await expect(stage).toBeVisible({ timeout: 30_000 })
  // Nothing is picked: the project's own numbers, and what is worth a look. Every folder opens and closes at once.
  const about = page.getByRole('complementary', { name: 'Overview' })
  await expect(about).toContainText('1 cycle'); await expect(about).toContainText('1 file nothing imports')
  await expect(stage.getByText(/^Arranging/)).toBeHidden()
  await shot(page, 'map')
  await stage.getByRole('button', { name: 'Expand all folders' }).click()
  await expect(stage.getByRole('button', { name: 'Expand all folders' })).toBeDisabled()
  await shot(page, 'map-open')
  await stage.getByRole('button', { name: 'Collapse all folders' }).click()
  await expect(stage.getByRole('button', { name: 'Collapse all folders' })).toBeDisabled()
  // One folder, at the arrow before its name. Picked from the list, it is in the middle of what the panel leaves free.
  await stage.getByRole('button', { name: 'Find' }).click()
  await page.getByLabel('Find a file or folder').last().fill('src/core'); await page.keyboard.press('Enter')
  const card = page.getByRole('complementary', { name: 'src/core' })
  await expect(card).toBeVisible()
  await page.waitForTimeout(500)
  const at = await stage.evaluate(el => { const r = el.querySelector('canvas')!.getBoundingClientRect(), k = parseInt(el.querySelector('[aria-label="Actual size"]')!.textContent!) / 100; return [r.x + (r.width - parseFloat(getComputedStyle(el).getPropertyValue('--beside'))) / 2 - 113 * k, r.y + r.height / 2] })
  await page.mouse.click(at[0], at[1])
  await expect(card.getByRole('button', { name: 'Collapse', exact: true })).toBeVisible()
  await shot(page, 'map-folder')
  await card.getByRole('button', { name: 'Collapse', exact: true }).click()
  await expect(card.getByRole('button', { name: 'Expand', exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Close' }).click()
  await stage.getByRole('button', { name: 'Hide the details' }).first().click()
  await expect(about).toBeHidden()
  await stage.getByRole('button', { name: 'Show the details' }).click()
  await expect(about).toBeVisible()

  // Found by name, and in the address: a reload shows the same.
  await stage.getByRole('button', { name: 'Find' }).click()
  await page.getByLabel('Find a file or folder').last().fill('orders.ts'); await page.keyboard.press('Enter')
  const panel = page.locator('.map-side')
  await expect(panel.getByRole('heading', { name: 'orders.ts' })).toBeVisible()
  await expect(panel).toContainText('Used by 3'); await expect(panel).toContainText('In a cycle of 2 files')
  await page.reload()
  await expect(page.locator('#snapshot')).toHaveCount(0, { timeout: 20_000 })
  await expect(panel.getByRole('heading', { name: 'orders.ts' })).toBeVisible({ timeout: 20_000 })
  await shot(page, 'map-file')
  await panel.getByRole('button', { name: 'Show what it affects' }).click()
  await expect(panel).toContainText('can reach 4 files')
  await panel.getByRole('button', { name: 'Open in editor' }).click()
  await expect.poll(() => existsSync(join(home, 'opened'))).toBe(true)

  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.locator('.section', { hasText: 'Nothing imports these' })).toContainText('Old.tsx')
  await expect(page.locator('.section', { hasText: 'Cycles' })).toContainText('orders.ts ↔ prices.ts')
  await shot(page, 'problems')
  await page.getByRole('button', { name: /^Routes/ }).click()
  await expect(page.getByRole('row', { name: /\/api\/orders/ })).toContainText('None found')
  await shot(page, 'routes')

  // Files changed since: opening the map reads them again, and Compare says what is new beside the last commit.
  write({ 'src/ui/New.tsx': "import { Cart } from './Cart'\nexport const New = Cart" })
  const before = git('status', '--porcelain')
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByRole('button', { name: 'Rescan' }).click()
  await expect(page.locator('.section', { hasText: 'Files' })).toContainText('New.tsx', { timeout: 30_000 })
  await shot(page, 'compare')
  expect(git('status', '--porcelain')).toBe(before)
})
