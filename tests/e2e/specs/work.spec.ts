import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'

/** Start work, with the real helper. `docker` is a script here; DOCKER_LIVE=1 also runs it with real containers. */
const link = async (page: Page) => {
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await page.getByRole('button', { name: 'Choose folder' }).click()
  const picker = page.getByRole('dialog', { name: 'Folder of Shop' })
  await picker.getByRole('button', { name: /^code/ }).click()
  await picker.getByRole('button', { name: /^shop/ }).click()
  await picker.getByRole('button', { name: 'Link shop' }).click()
  await expect(picker).toHaveCount(0)
}
const site = (home: string) => {
  const shop = join(home, 'code/shop')
  writeFileSync(join(shop, 'package.json'), JSON.stringify({ name: 'shop', scripts: { dev: 'node server.mjs', start: 'node server.mjs', build: 'true' } }))
  writeFileSync(join(shop, 'server.mjs'), "import http from 'node:http'; import fs from 'node:fs'; if (fs.existsSync('broken')) { console.error('no such table'); process.exit(3) } const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<title>The shop</title>') }).listen(0, '127.0.0.1', () => console.log('on http://localhost:' + s.address().port))")
  return shop
}
/** Two containers that remember in a file whether they run, and a pull that waits until it may go on. */
const fakeDocker = (home: string) => {
  const at = join(home, 'docker'); mkdirSync(at)
  writeFileSync(join(home, 'bin/docker'), `#!/bin/sh
cd "${at}"
case "$*" in
  "compose config --services") [ -e lag ] && sleep 4; printf 'db\\nmail\\n';;
  "compose up -d") echo "db Pulling"; while [ -e hold ]; do sleep 0.1; done; [ -e fail ] && { echo "port is already allocated" >&2; exit 1; }; touch up;;
  "compose stop") rm -f up;;
  ps*) [ -e up ] && printf 'a1\\nb2\\n'; exit 0;;
  inspect*) health=healthy; [ -e slow ] && health=starting
    one() { printf '{"Name":"/shop-%s-1","Config":{"Image":"%s","Labels":{"com.docker.compose.service":"%s","com.docker.compose.project.working_dir":"${join(home, 'code/shop')}"}},"State":{"Running":true,"StartedAt":"2026-01-01T00:00:00Z","Health":{"Status":"%s"}},"NetworkSettings":{"Ports":{}}}' "$1" "$2" "$1" "$3"; }
    printf '['; one db example/db $health; printf ','; one mail example/mail healthy; printf ']';;
esac
`)
  chmodSync(join(home, 'bin/docker'), 0o755)
  return { set: (name: string) => writeFileSync(join(at, name), ''), clear: (name: string) => execFileSync('rm', ['-f', join(at, name)]) }
}

test('Start work brings up the containers, the dev script, the site and the editor, and stops them again', async ({ page, home }) => {
  const shop = site(home), docker = fakeDocker(home), card = page.locator('.folder-card'), line = page.locator('.work-line')
  writeFileSync(join(shop, 'compose.yaml'), 'services: {}\n')
  await link(page)
  await expect(card).toContainText('2 containers stopped')
  await shot(page, 'idle')
  expect(await card.getByRole('button', { name: 'Open in VS Code' }).evaluate(b => (b as HTMLElement).innerText)).toMatch(/Open in\s+VS Code/)
  expect(await card.locator('.folder-open-in').evaluate(s => getComputedStyle(s).whiteSpace)).toBe('pre')
  // On a phone the three buttons share one row, inside the card.
  await page.setViewportSize({ width: 390, height: 860 })
  await expect.poll(async () => { const all = await card.locator('.folder-actions > .btn').evaluateAll(l => l.map(b => b.getBoundingClientRect())), box = (await card.boundingBox())!; return [new Set(all.map(b => b.top)).size, all.every(b => b.right <= box.x + box.width)] }).toEqual([1, true])
  await expect(page.getByRole('button', { name: 'Open in VS Code' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 860 })
  // The views have keys, and so has Start work.
  await page.keyboard.press('v'); await page.keyboard.press('c'); await expect(page).toHaveURL(/view=changes/)
  // Without git, Services is what the folder opens on, so the address doesn't name it.
  await page.keyboard.press('v'); await page.keyboard.press('s'); await expect(page).not.toHaveURL(/view=/)
  await expect(page.getByRole('button', { name: 'Services', exact: true })).toHaveAttribute('aria-pressed', 'true')
  docker.set('hold'); docker.set('slow')
  await page.keyboard.press('Shift+W')
  await expect(line.locator('[aria-current]')).toHaveText('Containers')
  await expect(line).toContainText('takes longer')
  await expect(line.getByRole('button', { name: 'Log' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start all' })).toBeDisabled()
  await shot(page, 'containers')
  docker.clear('hold')
  await expect(line).toContainText('Waiting for db')
  await expect(line.locator('[aria-current]')).toHaveText('Ready')
  const opened = page.context().waitForEvent('page')
  docker.clear('slow')
  const tab = await opened
  await expect(tab).toHaveTitle('The shop')
  await expect.poll(() => existsSync(join(home, 'opened')) && readFileSync(join(home, 'opened'), 'utf8')).toContain(`${shop}|${shop}`)
  await tab.close(); await page.bringToFront()
  await expect(card).toContainText('2 containers running')
  await expect(page.locator('.folder-card .fold')).not.toHaveAttribute('data-open')
  await shot(page, 'working')
  await page.getByRole('button', { name: 'Stop work' }).click()
  await expect(page.getByRole('button', { name: 'Start work' })).toBeVisible()
  await expect(card).toContainText('2 containers stopped')
})

test('Start work says what went wrong, can be cancelled, and runs the script that was chosen', async ({ page, home }) => {
  const shop = site(home), docker = fakeDocker(home), line = page.locator('.work-line'), start = page.getByRole('button', { name: 'Start work' })
  writeFileSync(join(shop, 'compose.yaml'), 'services: {}\n'); writeFileSync(join(shop, 'broken'), '')
  await link(page)
  docker.set('fail')
  await start.click()
  await expect(line.getByRole('alert')).toHaveText('The containers couldn’t start. See the log.')
  await line.getByRole('button', { name: 'Log' }).click()
  const log = page.locator('.win', { hasText: 'Log of compose.yaml' })
  await expect(log.locator('pre')).toContainText('port is already allocated')
  await log.getByRole('button', { name: 'Close' }).click()
  await shot(page, 'failed')
  await line.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.locator('.folder-card .fold')).not.toHaveAttribute('data-open')

  docker.clear('fail'); docker.set('hold')
  await start.click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(start).toBeVisible()
  await expect(page.locator('.folder-card')).toContainText('2 containers stopped')
  docker.clear('hold')

  await page.getByRole('button', { name: 'Folder actions' }).click()
  await page.getByRole('menuitem', { name: 'Start work runs' }).click()
  await page.getByRole('menuitemradio', { name: 'start' }).or(page.getByRole('menuitem', { name: 'start', exact: true })).click()
  await start.click()
  await expect(line.getByRole('alert')).toHaveText('start failed (3). The log says why.')
  await expect(line.locator('[data-is=done]')).toHaveText(['Containers', 'Ready'])
  await line.getByRole('button', { name: 'Log' }).click()
  await expect(page.locator('.win', { hasText: 'Log of start' }).locator('pre')).toContainText('no such table')
})

test('Stop work stops the containers too when Docker is slow to say that they run', async ({ page, home }) => {
  const shop = site(home), docker = fakeDocker(home), tabs = page.getByRole('navigation', { name: 'Project' })
  writeFileSync(join(shop, 'compose.yaml'), 'services: {}\n')
  await link(page)
  const opened = page.context().waitForEvent('page')
  await page.getByRole('button', { name: 'Start work' }).click()
  await (await opened).close(); await page.bringToFront()
  await expect(page.getByRole('button', { name: 'Stop work' })).toBeVisible()
  // A page that knows nothing yet: the script is known at once, the containers four seconds later, which is longer than the page waits between looks.
  await tabs.getByRole('link', { name: 'Notes' }).click()
  await page.reload()
  await expect(page.locator('#snapshot')).toHaveCount(0)
  docker.set('lag')
  await tabs.getByRole('link', { name: 'Folder' }).click()
  await page.getByRole('button', { name: 'Stop work' }).click()
  await expect(page.locator('.folder-card')).toContainText('2 containers stopped', { timeout: 25_000 })
  expect(existsSync(join(home, 'docker/up'))).toBe(false)
})

test('a project without containers only runs its script, and one with nothing to run has no button', async ({ page, home }) => {
  site(home)
  await link(page)
  const opened = page.context().waitForEvent('page')
  await page.getByRole('button', { name: 'Start work' }).click()
  await expect(await opened).toHaveTitle('The shop')
  await page.bringToFront()
  await page.getByRole('button', { name: 'Stop work' }).click()
  await expect(page.getByRole('button', { name: 'Start work' })).toBeVisible()
  writeFileSync(join(home, 'code/shop/package.json'), '{}')
  await page.reload()
  await expect(page.getByRole('button', { name: /^Open in/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start work' })).toHaveCount(0)
})

test('real containers: started, connected, and put in the project’s Data', async ({ page, home }) => {
  test.skip(!process.env.DOCKER_LIVE, 'needs Docker, postgres:17-alpine and redis:7-alpine: DOCKER_LIVE=1')
  test.setTimeout(120_000)
  const shop = site(home), name = `devflow-e2e-${process.pid}`, compose = (...args: string[]) => execFileSync('docker', ['compose', ...args], { cwd: shop, stdio: 'pipe' })
  writeFileSync(join(shop, 'compose.yaml'), `name: ${name}\nservices:\n  db:\n    image: postgres:17-alpine\n    environment: { POSTGRES_PASSWORD: one, POSTGRES_DB: shop }\n    ports: ["127.0.0.1::5432"]\n    tmpfs: /var/lib/postgresql/data\n  cache:\n    image: redis:7-alpine\n    ports: ["127.0.0.1::6379"]\n`)
  try {
    await link(page)
    const opened = page.context().waitForEvent('page', { timeout: 60_000 })
    await page.getByRole('button', { name: 'Start work' }).click()
    await expect(await opened).toHaveTitle('The shop', { timeout: 60_000 })
    await page.bringToFront()
    await expect(page.locator('.folder-card')).toContainText('2 containers running')
    await page.getByRole('button', { name: /^Services/ }).click()
    await expect(page.getByRole('link', { name: 'Open the data in db' })).toBeVisible()
    // A database’s port is no web page: said, not linked.
    await expect(page.locator('.service', { hasText: 'postgres' }).locator('.folder-port')).not.toHaveAttribute('href')
    await shot(page, 'live-services')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^Data/ }).click()
    const cards = page.locator('.db-card')
    await expect(cards).toHaveCount(2)
    const db = cards.filter({ hasText: `${name}-db-1` })
    await expect(db).toContainText('PostgreSQL 17'); await expect(db).toContainText('2 databases')
    await shot(page, 'live-data')
    // Taken out by hand: the next scan leaves it out.
    await db.getByRole('button', { name: /^Actions for/ }).click()
    await page.getByRole('menuitem', { name: 'Take out of project' }).click()
    await expect(cards).toHaveCount(1)
    await page.reload()
    await page.waitForTimeout(4000)
    await expect(cards).toHaveCount(1)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
    await page.getByRole('button', { name: 'Stop work' }).click()
    await expect(page.locator('.folder-card')).toContainText('2 containers stopped', { timeout: 30_000 })
  } finally { compose('down', '-v', '--timeout', '1') }
})
