import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { EXTENSION, expect, extensionIdOf, launch, signIn, test as base } from './fixtures'

/** Backing up and restoring with the real helper, from the menu to the file and back. PostgreSQL needs DB_LIVE=1 and the container of the helper's own live tests. */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
/** Chrome derives an unpacked extension's id from its folder. */
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
const shots = process.env.SHOTS_DIR

const test = base.extend<{ home: string; open: (server: object) => Promise<Page> }>({
  home: async ({}, use) => { const home = mkdtempSync(join(tmpdir(), 'dfb-')); mkdirSync(join(home, 'Downloads')); await use(home); rmSync(home, { recursive: true, force: true }) },
  open: async ({ github, home }, use) => {
    void github
    const profile = mkdtempSync(join(tmpdir(), 'devflow-backup-e2e-'))
    const env = { ...process.env, HOME: home, DEVFLOW_HOME: join(home, '.devflow'), DOCKER_CONFIG: join(homedir(), '.docker') } as Record<string, string>
    execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
    const context = await launch(profile, env)
    context.setDefaultTimeout(15_000)
    await use(async server => {
      const page = await context.newPage(), extension = await extensionIdOf(context)
      await signIn(page, extension)
      // Only the server of the test: what else runs on this computer is left alone.
      await page.evaluate(s => chrome.storage.local.set({ devflow_db_scan: { auto: false, ignored: [] }, devflow_db_servers: [s] }), { id: 'one', name: 'Mine', source: 'manual', createdAt: '2026-01-01T00:00:00Z', user: '', password: '', database: '', ...server })
      await page.goto(`chrome-extension://${extension}/index.html#/databases/one`)
      return page
    })
    await context.close()
    rmSync(profile, { recursive: true, force: true })
  },
})
test.skip(process.platform === 'win32', 'the manifest goes in the registry on Windows')

const pick = async (page: Page, menu: string, item: string) => { await page.getByRole('button', { name: `Actions for ${menu}` }).first().click(); await page.getByRole('menuitem', { name: item }).click() }
const choose = async (page: Page, menu: string, file: string) => { const chooser = page.waitForEvent('filechooser'); await pick(page, menu, 'Restore from a file…'); await (await chooser).setFiles(file) }
const downloads = (home: string) => readdirSync(join(home, 'Downloads')).sort()

test('SQLite: back up, restore, and a bad file changes nothing', async ({ home, open }) => {
  test.setTimeout(60_000)
  const file = join(home, 'notes.sqlite'), db = new DatabaseSync(file)
  db.exec("CREATE TABLE notes(id INTEGER PRIMARY KEY, text TEXT); INSERT INTO notes(text) VALUES ('kept')")
  const page = await open({ engine: 'sqlite', host: file, port: 0 })
  await pick(page, 'main', 'Back up…')
  await page.getByRole('button', { name: 'Back up', exact: true }).click()
  await expect(page.getByText(/^Saved .*notes-\d+-\d+\.sqlite \(/)).toBeVisible()
  const [saved] = downloads(home)
  db.exec("DELETE FROM notes; CREATE TABLE later(x)")

  const bad = join(home, 'bad.sql')
  writeFileSync(bad, 'CREATE TABLE half(a);\nNOPE;')
  await choose(page, 'main', bad)
  const dialog = page.getByRole('dialog', { name: /Restore into Mine/ })
  await expect(dialog.getByRole('radio')).toHaveCount(2)
  if (shots) for (const [w, h, scheme] of [[1280, 800, 'dark'], [1280, 800, 'light'], [390, 800, 'dark'], [390, 800, 'light']] as const) {
    await page.setViewportSize({ width: w, height: h }); await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, `restore-${w}-${scheme}.png`) })
  }
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Nothing was changed')
  if (shots) await page.screenshot({ path: join(shots, 'restore-error.png') })
  await page.setViewportSize({ width: 1280, height: 800 })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name = 'half'").get()).toEqual({ n: 0 })

  await choose(page, 'main', join(home, 'Downloads', saved))
  await expect(dialog.getByText(/takes the place of everything/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByText(/^Restored .*before-restore/)).toBeVisible()
  expect(db.prepare('SELECT text FROM notes').all()).toEqual([{ text: 'kept' }])
  expect(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name = 'later'").get()).toEqual({ n: 0 })
  expect(downloads(home)).toHaveLength(2)
  db.close()
})

test('PostgreSQL: a big database goes out and comes back over itself', async ({ home, open }) => {
  test.skip(!process.env.DB_LIVE, 'needs a server')
  test.setTimeout(120_000)
  const psql = (db: string, sql: string) => execFileSync('docker', ['exec', 'devflow-test-pg', 'psql', '-U', 'postgres', '-d', db, '-Atc', sql]).toString().trim()
  psql('postgres', 'DROP DATABASE IF EXISTS e2e_big'); psql('postgres', 'CREATE DATABASE e2e_big')
  psql('e2e_big', "CREATE TABLE big(id int PRIMARY KEY, t text, b bytea); INSERT INTO big SELECT i, 'é😀 ' || repeat(md5(i::text), 5), decode(md5(i::text), 'hex') FROM generate_series(1, 300000) i")
  const sum = () => psql('e2e_big', "SELECT count(*), md5(string_agg(md5(b::text || t), '' ORDER BY id)) FROM big"), was = sum()
  const page = await open({ engine: 'postgres', host: '127.0.0.1', port: 15432, user: 'postgres', password: 'pgpass', database: 'postgres', container: 'devflow-test-pg' })
  await page.goto(page.url().replace(/#.*/, '#/databases/one?db=e2e_big'))
  await pick(page, 'e2e_big', 'Back up…')
  await page.getByRole('button', { name: 'Back up', exact: true }).click()
  await expect(page.getByText(/^Saved .*e2e_big-/)).toBeVisible({ timeout: 40_000 })
  const file = join(home, 'Downloads', downloads(home)[0])
  expect(statSync(file).size).toBeGreaterThan(50 * 1024 * 1024)
  psql('e2e_big', 'DELETE FROM big WHERE id % 2 = 0; CREATE TABLE later(x int)')

  await choose(page, 'e2e_big', file)
  const dialog = page.getByRole('dialog', { name: /Restore into e2e_big/ })
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('already exists', { timeout: 40_000 })
  await dialog.getByText('Replace everything with the file').click()
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog.getByRole('status')).toBeVisible()
  await expect(page.getByText(/^Restored .*before-restore/)).toBeVisible({ timeout: 40_000 })
  expect(sum()).toBe(was)
  expect(psql('e2e_big', "SELECT to_regclass('later') IS NULL")).toBe('t')
  expect(readFileSync(join(home, 'Downloads', downloads(home).find(f => f.includes('before-restore'))!), 'latin1')).toContain('CREATE TABLE public.later')
  psql('postgres', 'DROP DATABASE e2e_big WITH (FORCE)')
})
