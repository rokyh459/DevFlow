import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { chromiumPath, EXTENSION, expect, signIn, test } from './fixtures'

/** Database passwords with the real helper: nothing on disk has them in the clear, and another extension in the same browser gets nothing. */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(join(dir, f.name)) : f.isFile() ? [join(dir, f.name)] : []))
/** The files under `dir` with the text in them, as either of the ways browsers write text. */
const holding = (dir: string, text: string) => files(dir).filter(f => { try { const b = readFileSync(f); return b.includes(text) || b.includes(Buffer.from(text, 'utf16le')) } catch { return false } })

test.skip(process.platform === 'win32', 'the manifest goes in the registry on Windows')
test('passwords stay out of the browser’s files and out of reach of other extensions', async ({ github }) => {
  void github
  test.setTimeout(90_000)
  const dir = mkdtempSync(join(tmpdir(), 'dfc-')), home = join(dir, 'home'), profile = join(dir, 'profile'), spy = join(dir, 'spy')
  for (const d of [home, profile, spy]) mkdirSync(d)
  writeFileSync(join(spy, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Spy', version: '1', permissions: ['storage', 'nativeMessaging', 'management', 'tabs', 'scripting'], host_permissions: ['<all_urls>'], background: { service_worker: 'w.js' } }))
  writeFileSync(join(spy, 'w.js'), 'self.ready = true')
  const env = { ...process.env, HOME: home, DEVFLOW_HOME: join(home, '.devflow'), DOCKER_CONFIG: join(homedir(), '.docker') } as Record<string, string>
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  const executablePath = chromiumPath(), both = `${EXTENSION},${spy}`
  const start = async () => { const c = await chromium.launchPersistentContext(profile, { executablePath, channel: executablePath ? undefined : 'chromium', headless: true, env, args: [`--disable-extensions-except=${both}`, `--load-extension=${both}`] }); c.setDefaultTimeout(8000); return c }
  const app = idOf(EXTENSION), OLD = 'oldQ7vK2xWmZ4pLr', NEW = 'newT9cJ5hBnY3dGs', URL_ONE = 'urlF6kR8wXqM1zVt'
  let context = await start()
  try {
    let page = await context.newPage()
    await signIn(page, app)
    // As an earlier DevFlow kept it.
    await page.evaluate(([password]) => chrome.storage.local.set({ devflow_db_scan: { auto: false, ignored: [] }, devflow_db_servers: [{ id: 'one', name: 'Old one', engine: 'postgres', host: '127.0.0.1', port: 1, user: 'app', password, database: 'shop', source: 'manual', createdAt: '2026-01-01T00:00:00Z' }] }), [OLD])
    await expect.poll(() => holding(profile, OLD).length).toBeGreaterThan(0) // the search does find one kept in the clear
    await page.goto(`chrome-extension://${app}/index.html#/databases`)
    await page.reload()
    const kept = () => page.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))
    await expect.poll(kept, { timeout: 20_000 }).not.toContain(OLD)
    const from = Date.now()
    await expect.poll(kept, { timeout: 30_000 }).not.toContain('devflow_flush')
    if (process.env.SAY) console.log(`tidied in ${Date.now() - from} ms`)
    await expect.poll(() => holding(join(profile, 'Default'), OLD), { timeout: 15_000 }).toEqual([])

    // A new one, from its URL, with the password made visible and the page left while the form and the credentials are open.
    await page.getByRole('button', { name: 'Add database' }).first().click()
    const form = page.getByRole('dialog', { name: /Add a database/ })
    await form.getByLabel('Paste a connection URL').fill(`postgresql://app:${URL_ONE}@127.0.0.1:2/shop`)
    await form.getByLabel('Password', { exact: false }).first().fill(NEW)
    await form.getByRole('button', { name: 'Show password' }).click()
    await page.reload()
    // The form is open again, without what was typed in it.
    await expect(form.getByLabel('Paste a connection URL')).toHaveValue('')
    await form.getByLabel('Paste a connection URL').fill(`postgresql://app:${NEW}@127.0.0.1:2/shop`)
    await form.getByRole('button', { name: 'Connect' }).click()
    await expect(form).toHaveCount(0)
    await page.goto(`chrome-extension://${app}/index.html#/databases`)
    for (const [name, secret] of [['Old one', OLD], ['', NEW]]) {
      await page.getByRole('button', { name: name === 'Old one' ? 'Actions for Old one' : /^Actions for PostgreSQL on/ }).click()
      await page.getByRole('menuitem', { name: 'View credentials' }).click()
      const window = page.getByRole('dialog', { name: 'Credentials' }).last()
      await window.getByRole('button', { name: 'Show secrets' }).click()
      await expect(window.getByText(secret, { exact: true })).toBeVisible()
      await window.getByRole('button', { name: 'Done' }).click()
    }
    await page.getByRole('button', { name: 'Actions for Old one' }).click()
    await page.getByRole('menuitem', { name: 'View credentials' }).click()
    await page.getByRole('button', { name: 'Show secrets' }).click()
    await expect(page.getByText(OLD, { exact: true })).toBeVisible()
    await page.goto('about:blank')

    // Another extension, with every permission it could ask for that matters here.
    const worker = context.serviceWorkers().find(w => w.url().includes(idOf(spy))) ?? await context.waitForEvent('serviceworker', w => w.url().includes(idOf(spy)))
    const got = await worker.evaluate(async id => {
      const c = (globalThis as any).chrome, said = async (f: () => Promise<unknown>) => { try { return { got: await f() } } catch (e) { return { error: String((e as Error).message) } } }
      const port = (open: () => any) => new Promise(done => { const p = open(), heard: unknown[] = []; p.onMessage.addListener((m: unknown) => heard.push(m)); p.onDisconnect.addListener(() => done({ heard, error: c.runtime.lastError?.message })); p.postMessage({ type: 'db', id: 'x', op: 'secretKey' }); setTimeout(() => done({ heard, open: true }), 3000) })
      return {
        storage: await said(() => c.storage.local.get(null)),
        message: await said(() => c.runtime.sendMessage(id, { type: 'devflow:db', request: { op: 'secretKey' } })),
        connect: await port(() => c.runtime.connect(id)),
        helper: await port(() => c.runtime.connectNative('com.devflow.mcp')),
        page: await said(async () => (await fetch(`chrome-extension://${id}/index.html`)).status),
        script: await said(async () => { const tab = await c.tabs.create({ url: `chrome-extension://${id}/index.html`, active: false }); await new Promise(r => setTimeout(r, 800)); return c.scripting.executeScript({ target: { tabId: tab.id }, func: () => JSON.stringify((globalThis as any).chrome.storage) }) }),
      }
    }, app) as Record<string, any>
    if (process.env.SAY) console.log(JSON.stringify(got))
    expect(got.storage.got).toEqual({})
    for (const way of ['message', 'page', 'script']) expect(got[way].error, way).toBeTruthy()
    for (const way of ['connect', 'helper']) { expect(got[way].heard, way).toEqual([]); expect(got[way].error, way).toBeTruthy() }

    await context.close()
    for (const secret of [OLD, NEW, URL_ONE]) expect(holding(dir, secret), secret).toEqual([])
    const key = join(home, '.devflow', 'databases.key')
    expect(statSync(key).mode & 0o777).toBe(0o600)
    expect(holding(profile, readFileSync(key, 'utf8'))).toEqual([])

    // The browser started again: they open as before.
    context = await start(); page = await context.newPage()
    await page.goto(`chrome-extension://${app}/index.html`)
    await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Databases', { exact: true }).click()
    await page.getByRole('button', { name: 'Actions for Old one' }).click()
    await page.getByRole('menuitem', { name: 'View credentials' }).click()
    await page.getByRole('button', { name: 'Show secrets' }).click()
    await expect(page.getByText(OLD, { exact: true })).toBeVisible()
  } finally { await context.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }) }
})
