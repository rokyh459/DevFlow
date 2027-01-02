import type { Page } from '@playwright/test'
import { COMMANDS } from '@devflow/core/shortcuts/commands'
import { strokesOf } from '@devflow/core/shortcuts/keys'
import { FakeGoogle, SCOPES } from '../support/fakeGoogle'
import { expect, test } from '../support/fixtures'
import { start as startMoney } from '../support/money'
import { seed } from '../support/seed'

/** Every shortcut DevFlow comes with, pressed once: what it does, with projects, GitHub and Google there. */

const SHOTS = process.env.KEY_SHOTS
const go = (page: Page, hash: string) => page.evaluate(h => { location.hash = h }, hash)
const press = async (page: Page, keys: string) => { for (const s of strokesOf(keys)) await page.keyboard.press(s.replace('Mod+', 'ControlOrMeta+')) }
const names = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.win')].filter(w => !(w as HTMLElement).inert && !w.hasAttribute('data-minimized')).map(w => w.getAttribute('aria-label') || document.getElementById(w.getAttribute('aria-labelledby') ?? '')?.textContent || w.querySelector('h2')?.textContent || '?'))
const away = async (page: Page) => {
  for (let i = 0; i < 6 && (await names(page)).length; i++) { await page.locator('.win:not([data-minimized])').last().getByRole('button', { name: 'Close', exact: true }).click({ timeout: 2000 }).catch(() => page.keyboard.press('Escape')); await page.waitForTimeout(350) }
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
}
const all = (test: (id: string) => boolean) => COMMANDS.filter(c => test(c.id)).flatMap(c => c.keys.map(keys => ({ ...c, keys })))
/** Goes through all of a kind before it fails, so one run says everything that is wrong. */
async function each<T extends { id: string; keys: string }>(list: T[], one: (c: T) => Promise<void>) {
  const wrong: string[] = []
  for (const c of list) await one(c).then(() => console.log(`ok    ${c.id}  ${c.keys}`), e => { wrong.push(`${c.id} (${c.keys}): ${String(e.message).replace(/\x1b\[\d+m/g, '').split('\n').filter(Boolean).slice(0, 5).join(' | ')}`); console.log(`WRONG ${wrong.at(-1)}`) })
  expect(wrong).toEqual([])
}

let relay = ''
test.beforeEach(async ({ github, app, context }) => {
  test.setTimeout(240_000)
  relay = ''
  void github
  const google = new FakeGoogle()
  await google.connect(context, app, { services: ['drive', 'docs', 'calendar', 'gmail', 'photos', 'contacts'], scopes: [...SCOPES, 'drive', 'contacts.readonly', 'contacts.other.readonly'] })
  await app.reload()
  await app.getByRole('link', { name: 'Relay', exact: true }).first().waitFor()
  relay = (await app.getByRole('link', { name: 'Relay', exact: true }).first().getAttribute('href'))!
})
test.use({ github: async ({ github }, use) => { await seed(github); await use(github) } })

test('every page opens by its keys', async ({ app }) => {
  await each(all(id => id.startsWith('go.') || id.startsWith('settings.')), async c => {
    await go(app, c.id === 'go.activity' ? '#/home' : '#/activity')
    await expect(app.locator('.page h1').first()).toBeVisible()
    // While Settings is still closing, the keys are its own.
    await expect(app.locator('.win')).toHaveCount(0)
    await press(app, c.keys)
    // Settings is a window over the page.
    const to = c.id === 'go.settings' ? 'activity\\?settings=account' : c.id.startsWith('go.') ? c.id.slice(3) : `activity\\?settings=${c.id.slice(9)}`
    await expect.poll(() => app.evaluate(() => location.hash)).toMatch(new RegExp(`^#/${to}($|[?])`))
    await expect(app.locator('.page h1').first()).toBeVisible()
  })
})

const WINDOW: Record<string, RegExp> = {
  'new.template': /template/i, 'new.block': /Plan time|time/i, 'new.journal': /journal/i, 'new.event': /event/i, 'new.mail': /message|mail/i, 'new.handoff': /handoff/i, 'new.database': /database|connect/i, 'new.cache': /cache|connect/i, 'new.storage': /storage|connect/i,
  'new.gdoc': /Google Doc/, 'new.gsheet': /Google Sheet/, 'new.repo': /repo/i, 'new.board': /board/i, 'new.skill': /skill/i, 'new.status': /status/i,
}
test('everything can be made, in the project that is open', async ({ app }) => {
  await startMoney(app)
  await each(all(id => id.startsWith('new.')), async c => {
    await go(app, relay)
    await expect(app.locator('.page h1').first()).toBeVisible()
    await press(app, c.keys)
    // A request is written on the API page, not in a window.
    if (c.id === 'new.request') { await expect(app).toHaveURL(/#\/api\?.*request=/); return away(app) }
    // Without a master password there is nothing to write in yet: it starts with that.
    if (c.id === 'new.password') return expect(app.getByRole('button', { name: 'Set a master password' })).toBeVisible()
    await expect.poll(async () => (await names(app)).join(), { timeout: 8000 }).toMatch(WINDOW[c.id] ?? new RegExp(c.label.replace('New ', ''), 'i'))
    if (SHOTS) { await app.waitForTimeout(400); await app.screenshot({ path: `${SHOTS}/${c.id}.png` }) }
    // Ready to write in, so the next key is text.
    await expect.poll(() => app.evaluate(() => !!document.activeElement?.closest('.win'))).toBe(true)
    await away(app)
  }).finally(() => away(app))
})

test('away from a project, what goes in one asks which', async ({ app }) => {
  const list = all(id => ['new.phase', 'new.milestone', 'new.folder', 'new.handoff', 'new.issue', 'new.pull', 'new.branch', 'new.tag', 'new.release'].includes(id))
  await each(list, async c => {
    await go(app, '#/activity')
    await press(app, c.keys)
    const ask = app.locator('.win').last()
    // Only one of the projects has a repo: what goes in a repo has nothing to ask.
    if (!['new.issue', 'new.pull', 'new.branch', 'new.tag', 'new.release'].includes(c.id)) {
      await expect(ask.getByRole('button', { name: 'Continue' })).toBeVisible()
      await ask.getByRole('combobox', { name: /Project/ }).first().click()
      await app.getByRole('option', { name: /Relay/ }).click()
      await ask.getByRole('button', { name: 'Continue' }).click()
    }
    await expect(app.getByRole('button', { name: 'Continue' })).toHaveCount(0)
    await expect.poll(async () => (await names(app)).length, { timeout: 8000 }).toBe(1)
    await away(app)
  }).finally(() => away(app))
})

test('the general ones', async ({ app }) => {
  const seen: Record<string, () => Promise<void>> = {
    search: async () => { await expect(app.getByRole('combobox', { name: 'Search or run a command' })).toBeFocused() },
    create: async () => { await expect(app.getByRole('dialog', { name: 'Create' })).toBeVisible(); await app.keyboard.press('Escape') },
    undo: async () => { await expect(app.getByText(/Undid|Undone|Nothing to undo/i).first()).toBeVisible() },
    sidebar: async () => { await expect(app.locator('html')).toHaveAttribute('data-sidebar', 'collapsed'); await app.keyboard.press('['); await expect(app.locator('html')).toHaveAttribute('data-sidebar', 'expanded') },
    shortcuts: async () => { await expect(app.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible() },
    'page.find': async () => { await expect.poll(() => app.evaluate(() => (document.activeElement as HTMLInputElement).tagName)).toBe('INPUT') },
    focus: async () => { await expect.poll(async () => (await names(app)).join()).toMatch(/focus/i) },
    sync: async () => { await expect(app.getByText(/backed up|up to date|Nothing to|Synced/i).first()).toBeVisible() },
    'passwords.lock': async () => { await expect(app.getByText('Passwords is locked')).toBeVisible() },
    theme: async () => { await expect(app.locator('html')).toHaveAttribute('data-theme', 'dark') },
    'edit-sidebar': async () => { await expect(app.getByRole('complementary', { name: 'Sidebar' }).getByRole('button', { name: /Done|Save/ })).toBeVisible() },
  }
  await each(COMMANDS.filter(c => c.group === 'General').flatMap(c => c.keys.map(keys => ({ id: c.id, keys }))), async c => {
    await go(app, '#/inbox')
    await expect(app.locator('.page h1').first()).toBeVisible()
    await press(app, c.keys)
    await seen[c.id]()
    await away(app)
  })
})

test('those of a project, an open task and Today', async ({ app }) => {
  const id = relay.split('/').pop()!
  await each(all(x => x.startsWith('project.')), async c => {
    await go(app, c.id === 'project.overview' ? `${relay}/tasks` : relay)
    await expect(app.getByRole('heading', { level: 1, name: /Relay/ }).first()).toBeVisible()
    await press(app, c.keys)
    if (c.id === 'project.edit') { await expect.poll(async () => (await names(app)).join()).toMatch(/Edit|Relay/); return away(app) }
    if (c.id === 'project.refresh') return expect(app.getByText('Read octo/relay again')).toBeVisible()
    const tab = c.id.slice(8)
    await expect.poll(() => app.evaluate(() => location.hash)).toMatch(new RegExp(`^#/projects/${id}${tab === 'overview' ? '/?$' : `/${tab}`}`))
  })
  const open = async () => {
    await go(app, '#/home'); await go(app, `${relay}/tasks`)
    // On its title: the middle of the row can be one of its controls.
    await app.getByRole('button', { name: /^Open Time out slow receivers/ }).first().click({ position: { x: 180, y: 20 } })
    await expect(app.locator('[data-window^="task:"]')).toBeVisible()
    await app.waitForTimeout(500)
  }
  const task = app.locator('[data-window^="task:"]'), done: Record<string, () => Promise<void>> = {
    'task.done': async () => { await expect(task.locator('[data-key="status"]')).toContainText('Done'); await app.keyboard.press('x'); await expect(task.locator('[data-key="status"]')).not.toContainText('Done') },
    'task.status': () => expect(app.getByRole('option', { name: 'In Progress' })).toBeVisible(), 'task.priority': () => expect(app.getByRole('option', { name: 'Urgent' })).toBeVisible(), 'task.size': () => expect(app.getByRole('option').first()).toBeVisible(),
    'task.due': () => expect(app.getByRole('grid').first()).toBeVisible(), 'task.edit': () => expect(task.locator('.detail-title')).toBeFocused(),
    'task.plan': () => expect.poll(async () => (await names(app)).length).toBe(2), 'task.focus': () => expect.poll(async () => (await names(app)).join()).toMatch(/focus/i),
    'task.locate': () => expect(app.getByText(/copied/i).first()).toBeVisible(), 'task.trash': () => expect(app.getByText(/Trash/).last()).toBeVisible(),
  }
  await each(all(x => x.startsWith('task.')), async c => { await open(); await press(app, c.keys); await done[c.id](); await app.keyboard.press('Escape'); await away(app) })
  await each(all(x => x.startsWith('routine.')), async c => {
    await go(app, c.id === 'routine.today' ? '#/routine?day=2026-01-05' : c.id === 'routine.day' ? '#/routine?view=week' : '#/routine')
    await expect(app.locator('.day-nav')).toBeVisible()
    await press(app, c.keys)
    await expect.poll(() => app.evaluate(() => location.hash)).toMatch({ 'routine.today': /^#\/routine$/, 'routine.day': /^#\/routine$/, 'routine.week': /view=week/, 'routine.month': /view=month/ }[c.id]!)
  })
})

test('those of a database, a cache, a storage and Google files', async ({ app }) => {
  await app.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime), seen: string[] = (window as any).asked = []
    const column = (name: string) => ({ name, type: 'number', rawType: 'int', nullable: false, default: null, primary: name === 'id', auto: false, comment: '' })
    const answers: Record<string, (r: any) => unknown> = {
      secretKey: () => ({ key: btoa('k'.repeat(32)) }), ping: () => ({ version: '99.0.0', engines: ['mysql', 'mariadb', 'postgres', 'sqlite', 'mongodb', 'redis', 's3'] }), test: () => ({ version: '1' }),
      discover: () => ({ servers: [['postgres', 5499, 'pg'], ['mongodb', 27017, 'mongo'], ['redis', 6399, 'redis'], ['s3', 9099, 'files']].map(([engine, port, label]) => ({ engine, host: '127.0.0.1', port, version: '1', label, source: 'docker', container: label, running: true, user: 'u', password: 'p', database: engine === 's3' ? 'us-east-1' : '' })) }),
      databases: () => ({ databases: [{ name: 'shop', size: 1, tables: 1, encoding: 'UTF8', system: false }] }), tables: r => ({ tables: [{ schema: r.server.engine === 'postgres' ? 'public' : null, name: 'hours', kind: 'table', rows: 1, size: 1, comment: '' }] }),
      rows: () => ({ columns: [{ name: 'id', type: 'number' }], rows: [['1']], total: 1, approximate: false, cut: [] }), structure: () => ({ columns: [column('id')], indexes: [], foreignKeys: [], checks: [], triggers: [], ddl: '' }), schema: () => ({ tables: [] }),
      documents: () => ({ documents: [{ id: '1', json: '{"_id":1}' }], more: false, total: 1 }),
      'redis.info': () => ({ sections: {}, keys: { 0: 1 }, databases: 16, slow: [] }), 'redis.scan': () => ({ cursor: '0', keys: [{ key: 'a', type: 'string', ttl: -1 }] }),
      's3.buckets': () => ({ buckets: [{ name: 'media', createdAt: null }] }), 's3.list': () => ({ folders: [], files: [], objects: [], prefixes: [], next: null }),
    }
    ;(chrome.runtime as any).sendMessage = (m: any, ...rest: any[]) => { if (m?.type !== 'devflow:db') return send(m, ...rest); seen.push(m.request.op); return Promise.resolve({ ok: true, result: answers[m.request.op]?.(m.request) ?? {} }) }
  })
  await app.reload()
  for (const page of ['databases', 'caches', 'storage']) { await go(app, `#/${page}`); await expect(app.getByRole('heading', { level: 3 }).first()).toBeVisible() }
  const servers = await app.evaluate(async () => (await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as { id: string; engine: string }[])
  const of = (engine: string) => servers.find(s => s.engine === engine)!.id
  const keyOf = Object.fromEntries(COMMANDS.map(c => [c.id, c.keys[0]]))
  const at = { sql: `#/databases/${of('postgres')}?db=shop&schema=public&table=hours`, mongo: `#/databases/${of('mongodb')}?db=shop&table=hours`, redis: `#/caches/${of('redis')}?db=0`, s3: `#/storage/${of('s3')}`, bucket: `#/storage/${of('s3')}?bucket=media` }
  const opens = (name: RegExp) => async () => { await expect.poll(async () => (await names(app)).join()).toMatch(name) }
  const reads = async () => { await expect.poll(() => app.evaluate(() => (window as any).asked.length)).toBeGreaterThan(0) }
  const picks = async () => { await expect.poll(() => app.evaluate(() => (window as any).picked ?? 0)).toBeGreaterThan(0) }
  await app.evaluate(() => { const was = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') (window as any).picked = ((window as any).picked ?? 0) + 1; else was.call(this) } })
  const list: { id: string; on: string; keys: string; then: () => Promise<void> }[] = ([
    ['data.add', at.sql, opens(/row|hours/i)], ['data.table', at.sql, opens(/table/i)], ['data.database', at.sql, opens(/database/i)], ['data.refresh', at.sql, reads],
    ['data.add', at.mongo, opens(/document/i)], ['data.table', at.mongo, opens(/collection/i)], ['data.database', at.mongo, opens(/database|collection/i)], ['data.refresh', at.mongo, reads],
    ['data.add', at.redis, opens(/key/i)], ['data.refresh', at.redis, reads],
    ['data.database', at.s3, opens(/bucket/i)], ['data.refresh', at.s3, reads], ['data.folder', at.bucket, opens(/folder/i)], ['data.upload', at.bucket, picks],
    ['files.folder', '#/google/drive', opens(/folder/i)], ['files.upload', '#/google/drive', picks],
  ] as [string, string, () => Promise<void>][]).map(([id, on, then]) => ({ id, on, then, keys: keyOf[id] }))
  await each(list, async c => {
    await go(app, '#/home'); await go(app, c.on)
    await app.waitForTimeout(1200)
    await app.evaluate(() => { (window as any).asked.length = 0; (window as any).picked = 0; (document.activeElement as HTMLElement)?.blur() })
    await press(app, c.keys)
    await c.then().catch(async e => { await app.screenshot({ path: `build/test-results/${c.id}-${c.on.split('/')[1]}.png` }); throw e })
    await away(app)
  })
})

test('those of GitHub, the journal, notifications and Google', async ({ app }) => {
  const hash = (re: RegExp) => () => expect.poll(() => app.evaluate(() => location.hash)).toMatch(re)
  const at = async (page: string, ids: Record<string, () => Promise<unknown>>) => each(all(id => id in ids), async c => {
    await go(app, '#/home'); await go(app, page)
    await expect(app.locator('.page h1').first()).toBeVisible()
    await app.waitForTimeout(700)
    await app.evaluate(() => (document.activeElement as HTMLElement)?.blur())
    await press(app, c.keys)
    await ids[c.id]()
    await away(app)
  })
  const repo = ['code', 'commits', 'pulls', 'issues', 'actions', 'releases', 'tags', 'branches', 'labels', 'discussions', 'security', 'insights']
  await at(`${relay}/github`, Object.fromEntries(repo.map(v => [`repo.${v}`, hash(new RegExp(`show=${v}`))])))
  await at(`${relay}/github?show=code`, { 'repo.summary': hash(/github$/) })
  const window = (re: RegExp) => () => expect.poll(async () => (await names(app)).join()).toMatch(re)
  await at('#/routine/journal', { 'journal.week': hash(/kind=week/), 'journal.prev': hash(/day=/) })
  await at('#/routine/journal?day=2026-01-05', { 'journal.today': hash(/journal$/), 'journal.next': hash(/day=2026-01-06/) })
  await at('#/routine/journal?kind=week', { 'journal.day': hash(/journal$/) })
  await at('#/notifications', { 'notifications.unread': hash(/show=unread/), 'notifications.app': hash(/from=app/), 'notifications.github': hash(/from=github/), 'notifications.google': hash(/from=google/) })
  await at('#/notifications?from=app', { 'notifications.all': hash(/notifications$/) })
  await at('#/google/calendar?on=2026-01-05&view=month', { 'calendar.week': hash(/view=week/), 'calendar.list': hash(/view=list/), 'calendar.prev': hash(/on=2025-12/), 'calendar.next': hash(/on=2026-02/), 'calendar.add': window(/event/i) })
  await at('#/google/calendar?on=2026-01-05&view=week', { 'calendar.month': hash(/view=month/) })
  await at('#/google/gmail', { 'mail.next': hash(/gmail\/inbox\/.+/) })
})

test('an open email is answered, starred and put away by key', async ({ app }) => {
  const tools = app.locator('.g-mail-read'), open = async () => {
    await go(app, '#/home'); await go(app, '#/google/gmail')
    await app.locator('.g-thread-open').first().click()
    await expect(tools.getByRole('button', { name: 'Reply', exact: true })).toBeVisible()
  }
  await open()
  await press(app, 'M'); await expect(app.locator('.g-mail-full')).toBeVisible()
  await press(app, 'M'); await expect(app.locator('.g-mail-full')).toHaveCount(0)
  const star = tools.locator('.g-thread-star'), was = await star.getAttribute('aria-pressed')
  await press(app, '*'); await expect(star).not.toHaveAttribute('aria-pressed', was!)
  await press(app, 'R'); await expect.poll(async () => (await names(app)).length).toBe(1); await away(app)
  await press(app, 'Y'); await expect(app).toHaveURL(/gmail\/inbox$/)
})

const rows = (page: Page, table: string) => page.evaluate(t => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction(t).objectStore(t).getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } } }), table)

test('what is made by key is saved, in the right place', async ({ app }) => {
  const id = relay.split('/').pop()!, win = app.locator('.win').last()
  await go(app, relay)
  await expect(app.getByRole('heading', { level: 1, name: /Relay/ }).first()).toBeVisible()

  await press(app, 'C S')
  await win.getByLabel('Title').fill('By key')
  await win.getByRole('button', { name: 'Save' }).click()
  await expect.poll(async () => (await rows(app, 'snippets')).find(s => s.title === 'By key')?.projectId).toBe(id)

  await expect(app.locator('.win')).toHaveCount(0)
  await press(app, 'C O')
  await win.getByLabel('Next').fill('Do the rest')
  await win.getByLabel('Already done').fill('The first half')
  await win.getByRole('button', { name: 'Hand off' }).click()
  await expect.poll(async () => (await rows(app, 'notes')).some(n => n.projectId === id && JSON.stringify(n).includes('Do the rest'))).toBe(true)

  await expect(app.locator('.win')).toHaveCount(0)
  await press(app, 'C J')
  await win.getByRole('textbox').first().click()
  await app.keyboard.type('A good day')
  await app.waitForTimeout(1500)
  await away(app)
  expect(JSON.stringify(await rows(app, 'journals'))).toContain('A good day')

  await press(app, 'C E')
  await win.getByLabel('Title').fill('Planning')
  await win.getByRole('button', { name: 'Save event' }).click()
  await expect(app.locator('.win')).toHaveCount(0)

  await press(app, 'C Shift+D')
  await win.getByLabel('Name').fill('Report')
  await win.getByRole('button', { name: 'Create doc', exact: true }).click()
  await expect(app).toHaveURL(/google\/docs\/file\//)
})

test('Alt+N works while a doc is being written, and letters there stay text', async ({ app }) => {
  await go(app, `${relay}/docs`)
  await press(app, 'C D')
  await app.locator('.win').last().getByLabel('Title').fill('Keys')
  await app.keyboard.press('Enter')
  const text = app.locator('#root .ProseMirror').last()
  await text.click()
  await app.keyboard.type('cn gh 1')
  await expect(text).toContainText('cn gh 1')
  await app.keyboard.press('Alt+n')
  await expect(app.getByRole('dialog', { name: 'Create' })).toBeVisible()
  await app.keyboard.press('t')
  await expect(app.getByRole('dialog', { name: 'New task' })).toBeVisible()
  await expect(text).toContainText('cn gh 1')
  await expect(text).not.toContainText('1t')
})

test('the popup hears them too', async ({ app, context, extensionId }) => {
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 800, height: 600 })
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  const inside = popup.frameLocator('iframe')
  await inside.getByRole('heading', { level: 1 }).first().click()
  await press(popup, 'C N')
  await expect(inside.getByRole('dialog', { name: 'New note' })).toBeVisible()
  void app
})
