/**
 * The real extension in a throwaway Chromium and the real app, joined the way they are on a person's computer: Chromium
 * starts the app's program as the relay. Signing in and out on one side shows on the other, also when one is closed.
 */
import type { BrowserContext, Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { EXTENSION, extensionIdOf, launch, signIn } from '../../../tests/e2e/support/fixtures'
import { BIN, click, errors, find, github, go, into, keys, mouse, PROFILE, run, runAsync, shot, sleep, type, until, withApp } from './harness'

withApp()

const profile = mkdtempSync(join(tmpdir(), 'devflow-link-e2e-'))
const data = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'app.devflow.desktop/profiles', PROFILE)
let context: BrowserContext
let page: Page
let extension: string
const open = async () => {
  context = await launch(profile, { ...process.env, DEVFLOW_PROFILE: PROFILE } as Record<string, string>)
  extension = await extensionIdOf(context)
  page = await context.newPage()
}
/** What each side has stored under a key. */
const inExtension = (key = 'devflow_auth') => page.evaluate(async k => (await chrome.storage.local.get(k))[k] as any ?? null, key)
const inApp = (key = 'devflow_auth') => runAsync<any>(`const done = arguments[arguments.length - 1]; chrome.storage.local.get(arguments[0]).then(r => done(r[arguments[0]] ?? null))`, key)
const token = async (read: () => Promise<any>) => (await read())?.token ?? 'none'

beforeAll(async () => {
  const id = [...createHash('sha256').update(EXTENSION).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')
  mkdirSync(join(profile, 'NativeMessagingHosts'), { recursive: true })
  writeFileSync(join(profile, 'NativeMessagingHosts/com.devflow.desktop.json'), JSON.stringify({ name: 'com.devflow.desktop', description: 'test', path: BIN, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] }))
  await open()
}, 60_000)
afterAll(() => context?.close())

test('signing in to the extension signs in the app', async () => {
  await signIn(page, extension)
  await into('main')
  await until('the app to have the sign-in', async () => (await token(inApp)) === 'ghp_fake')
  await go('home')
  await find('Projects', 'a')
  await shot('link-signed-in')
  expect(await inApp()).toEqual(await inExtension())
}, 60_000)

test('a renewed token goes both ways', async () => {
  await run(`chrome.storage.local.get('devflow_auth').then(r => chrome.storage.local.set({ devflow_auth: { ...r.devflow_auth, token: 'ghp_from_app' } }))`)
  await expect.poll(() => token(inExtension)).toBe('ghp_from_app')
  await page.evaluate(async () => { const { devflow_auth } = await chrome.storage.local.get('devflow_auth'); await chrome.storage.local.set({ devflow_auth: { ...devflow_auth as object, token: 'ghp_from_extension' } }) })
  await until('the app to have the token', async () => (await token(inApp)) === 'ghp_from_extension')
})

test('Google goes both ways, and the app gets a working token from the extension', async () => {
  const scopes = ['https://www.googleapis.com/auth/calendar.events']
  await page.evaluate(async s => {
    await chrome.storage.session.set({ google_token: { value: 'ya29.fake', until: Date.now() + 3000_000, scopes: s } })
    await chrome.storage.local.set({ devflow_google: { email: 'octo@example.com', name: 'Octo', picture: null, services: ['calendar'], agents: {}, scopes: s } })
  }, scopes)
  await until('the app to have Google', async () => (await inApp('devflow_google'))?.email === 'octo@example.com')
  // As a page asks when it can't renew a token itself.
  const r = await runAsync<any>(`const done = arguments[arguments.length - 1]; chrome.runtime.sendMessage({ type: 'devflow:link-ask', method: 'google', workspace: 'default', params: { email: 'octo@example.com', scopes: arguments[0] } }).then(done)`, scopes)
  expect(r).toMatchObject({ ok: true, answer: { value: 'ya29.fake' } })
  await run(`chrome.storage.local.set({ devflow_google: null })`)
  await expect.poll(() => inExtension('devflow_google')).toBeNull()
})

/** Titles of the tasks in a page's database, read past the app's own code. */
const readTitles = `new Promise((ok, no) => { const r = indexedDB.open('devflow-v3'); r.onerror = () => no(r.error); r.onsuccess = () => { const q = r.result.transaction('tasks').objectStore('tasks').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.filter(t => !t.deletedAt).map(t => t.title).sort()) } } })`
const titlesInExtension = () => page.evaluate(readTitles) as Promise<string[]>
const titlesInApp = () => runAsync<string[]>(`const done = arguments[arguments.length - 1]; ${readTitles}.then(done, e => done([String(e)]))`)
const commits = () => github.repos.get('octo/devflow-backup')?.commits.size ?? 0

test('a task made in one shows in the other at once, without a commit on GitHub', async () => {
  await page.goto(`chrome-extension://${extension}/index.html#/inbox`)
  await run('location.hash = "#/inbox"')
  await expect.poll(titlesInApp).toEqual(await titlesInExtension())
  const before = commits()
  const add = async (title: string) => {
    await page.locator('.add-task input').first().fill(title, { timeout: 8000 })
    await page.keyboard.press('Enter')
  }
  await add('Made in the extension')
  const from = Date.now()
  await until('the task on the app’s screen', () => run(`return document.body.innerText.includes('Made in the extension')`))
  console.log(`extension → app's screen: ${Date.now() - from} ms`)
  await type('.add-task input', 'Made in the app\uE007')
  await page.getByText('Made in the app').first().waitFor({ timeout: 5000 })
  await shot('link-tasks')
  expect(await titlesInApp()).toEqual(await titlesInExtension())
  expect(commits()).toBe(before)
}, 60_000)

/** The docs in a page's database. */
const readDocs = readTitles.replaceAll('tasks', 'docs').replace('t.title).sort()', '({ id: t.id, format: t.format, body: t.body }))')
type D = { id: string; format: string; body: string }
const docsInApp = () => runAsync<D[]>(`const done = arguments[arguments.length - 1]; ${readDocs}.then(done, e => done([String(e)]))`)
const docsInExtension = () => page.evaluate(readDocs) as Promise<D[]>
/** Where something in the app's window is: in the page, or in the doc's own part of it. */
const where = (selector: string) => run<{ x: number; y: number } | null>(`
  const e = document.querySelector(arguments[0]) ?? document.querySelector('[data-testid=doc]')?.shadowRoot?.querySelector(arguments[0])
  if (!e) return null
  e.scrollIntoView({ block: 'center' })
  const r = e.getBoundingClientRect()
  return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null`, selector)

test('a drawing made in the app stays open while both are in step, and is in the doc in both', async () => {
  await errors()
  await errors('background')
  await page.goto(`chrome-extension://${extension}/index.html#/inbox/docs`)
  await go('inbox/docs')
  await click('Create doc')
  const at = await until('the text', () => where('.ProseMirror > p:last-child, .ProseMirror > :last-child'))
  await mouse([at.x, at.y])
  await keys('/diagram')
  await until('the menu', () => where('.ed-slash [role=option]'))
  await sleep(1500) // long enough for "/diagram" to be saved as text, and to come back from the extension
  await keys('\uE007')
  await until('the board', () => where('.drawing-board canvas.interactive'))
  await run(`document.querySelector('.drawing-board').dataset.same = '1'`)
  const box = async (dx: number, dy: number) => {
    const tool = (await until('the tool', () => where('.drawing-board label[title^="Rectangle"]')))!
    await mouse([tool.x, tool.y])
    const c = (await where('.drawing-board canvas.interactive'))!
    await sleep(250) // Excalidraw hears of a scroll a moment later
    await mouse([c.x + dx, c.y + dy], [c.x + dx + 50, c.y + dy + 30], [c.x + dx + 120, c.y + dy + 70])
  }
  await sleep(500)
  await box(-120, -40)
  await shot('drawing-open')
  const drawn = (l: D[]) => { const f = l.find(d => d.format === 'file'); return !!f && l.some(d => d.body.includes(`file:${f.id}`)) && l.length === 2 }
  await until('the drawing in the doc, in the app', async () => drawn(await docsInApp()))
  await expect.poll(async () => drawn(await docsInExtension()), { timeout: 8000 }).toBe(true)
  // The other side writes in the same doc while the board is open.
  const doc = (await docsInApp()).find(d => d.format === 'md')!
  await page.goto(`chrome-extension://${extension}/index.html#/inbox/docs/${doc.id}`)
  const text = page.locator('.ProseMirror')
  await page.locator('img.drawing').waitFor()
  await text.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('From the extension.')
  await until('what the extension wrote', () => run(`return document.querySelector('[data-testid=doc]').shadowRoot.querySelector('.ProseMirror').textContent.includes('From the extension.')`))
  expect(await run(`return !!document.querySelector('.drawing-board[data-same]')`)).toBe(true)
  await box(60, 20)
  await sleep(2500)
  await run(`[...document.querySelectorAll('.drawing-board button')].find(b => b.textContent === 'Done').click()`)
  await until('the picture', () => where('img.drawing'))
  await shot('drawing-done')
  // Two boxes of 120 × 70, where they were drawn.
  expect(await run(`return document.querySelector('[data-testid=doc]').shadowRoot.querySelector('img.drawing').naturalHeight`)).toBeLessThan(200)
  expect((await docsInApp()).length).toBe(2)
  await expect.poll(async () => JSON.stringify((await docsInExtension()).sort((a, b) => a.id < b.id ? -1 : 1))).toBe(JSON.stringify((await docsInApp()).sort((a, b) => a.id < b.id ? -1 : 1)))
  expect(await errors()).toEqual([])
  expect(await errors('background')).toEqual([])
}, 120_000)

test('Sync now in the extension is the app’s backup, with what both made, once', async () => {
  const before = commits()
  const r = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now', workspace: 'default' })) as any
  expect(r).toMatchObject({ ok: true, result: { conflicts: 0 } })
  expect(commits()).toBe(before + 1)
  const of = () => page.evaluate(`new Promise(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('backup').objectStore('backup').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result[0]) } } })`) as Promise<any>
  // The extension goes on from that very commit, as if it had made it.
  await expect.poll(async () => (await of()).lastCommit, { timeout: 5000 }).toBe(github.repos.get('octo/devflow-backup')!.refs.get('main'))
  expect((await of()).lastPushedAt).toBeTruthy()
})

test('Settings says the two are connected', async () => {
  await run('location.hash = "#/settings/backup"')
  await until('the row', () => run(`return document.body.innerText.includes('Connected. A change in one shows up')`))
  await shot('link-settings')
  await page.goto(`chrome-extension://${extension}/index.html#/settings/backup`)
  await page.getByText('Connected. A change in one shows up').waitFor()
  await page.setViewportSize({ width: 390, height: 800 })
  await page.screenshot({ path: resolve('build/desktop-e2e/link-settings-extension-390.png') })
  await page.setViewportSize({ width: 1280, height: 800 })
})

test('Settings says signing out counts for both, and it does', async () => {
  await run('location.reload()')
  await find('Projects', 'a')
  await go('settings/account')
  await click('Sign out')
  await until('the question', () => run(`return document.body.innerText.includes('This signs out the Chrome extension too')`))
  await shot('link-sign-out')
  await run(`[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Sign out').at(-1).click()`)
  await expect.poll(() => token(inExtension)).toBe('none')
  await page.getByRole('button', { name: 'Sign in with GitHub' }).waitFor()
})

test('what the app does while Chrome is closed is there when it opens', async () => {
  await context.close()
  await run(`chrome.storage.local.set({ devflow_auth: { token: 'ghp_while_closed', login: 'octo', name: 'Octo', avatarUrl: null, method: 'token' } })`)
  await open()
  await page.goto(`chrome-extension://${extension}/index.html`)
  await expect.poll(() => token(inExtension), { timeout: 15_000 }).toBe('ghp_while_closed')
}, 60_000)

test('only this user can read what holds the sign-ins', () => {
  for (const f of ['storage-local.json', 'link-from-app.json', 'link.sock']) expect(statSync(join(data, f)).mode & 0o077, f).toBe(0)
  expect(JSON.parse(readFileSync(join(data, 'link-from-app.json'), 'utf8')).items.devflow_auth.account).toBe('octo')
})
