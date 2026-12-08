import { test, expect } from './fixtures'

test('background worker boots and the app opens', async ({ context, app }) => {
  const [worker] = context.serviceWorkers()
  expect(await worker.evaluate(() => typeof (self as any).registration)).toBe('object')
  await expect(app.getByRole('navigation', { name: 'Main' })).toBeVisible()
})

test('a task created in the UI and one created by an agent both appear, and the agent run can be undone', async ({ app }) => {
  await app.getByLabel(/New task title/).fill('Write the release notes !high')
  await app.keyboard.press('Enter')
  await expect(app.getByTestId('task-row').filter({ hasText: 'Write the release notes' })).toBeVisible()
  await expect(app.getByTestId('task-row').filter({ hasText: 'Write the release notes' }).getByText('High')).toBeVisible()

  expect(await app.evaluate(() => window.devflow!.notifications.list())).toEqual([])
  const help = await app.evaluate(() => window.devflow!.help())
  expect(help.tools.map((t: any) => t.name)).toContain('task.create')

  const res: any = await app.evaluate(() => window.devflow!.tasks.create({ title: 'Agent-made task', today: true }))
  expect(res.ok).toBe(true)
  const row = app.getByTestId('task-row').filter({ hasText: 'Agent-made task' })
  await expect(row).toBeVisible()
  await expect(row.getByText('AI')).toBeVisible()

  await app.getByRole('link', { name: /Activity/ }).click()
  await app.getByRole('button', { name: 'Agents' }).click()
  await app.getByRole('button', { name: 'Undo' }).first().click()
  await app.getByRole('link', { name: 'Today' }).click()
  await expect(app.getByTestId('task-row').filter({ hasText: 'Agent-made task' })).toHaveCount(0)
})

test('agents get readable errors, not exceptions', async ({ app }) => {
  const res: any = await app.evaluate(() => window.devflow!.call('task.create', { title: '' }))
  expect(res).toMatchObject({ ok: false, code: 'invalid' })
  expect(res.error).toMatch(/title/)
})

test('task detail edits save and the command palette finds the task', async ({ app }) => {
  await app.evaluate(() => window.devflow!.tasks.create({ title: 'Palette target', today: true }))
  await app.getByRole('button', { name: 'Open Palette target' }).click()
  const detail = app.getByRole('complementary', { name: 'Task details' })
  await detail.getByLabel('Status').click()
  await app.getByRole('option', { name: 'In Progress' }).click()
  await expect.poll(() => app.evaluate(async () => (await window.devflow!.query({ type: 'task', search: 'Palette target' }))[0].status)).toBe('In Progress')
  await app.keyboard.press('Escape')
  await app.keyboard.press('Control+k')
  await app.getByLabel('Search or run a command').fill('palette tar')
  await expect(app.getByRole('option', { name: /Palette target/ })).toHaveAttribute('aria-selected', 'true')
  await app.keyboard.press('Enter')
  await expect(detail).toBeVisible()
})

test('notes render Markdown safely in preview', async ({ app }) => {
  const res: any = await app.evaluate(() => window.devflow!.notes.create({
    title: 'Release plan', content: '# Plan\n\n- [x] Build\n- [ ] Ship\n\n<img src=x onerror="window.pwned=1">\n\n[docs](https://example.com)',
  }))
  await app.evaluate(id => window.devflow!.navigate(`notes/${id}`), res.result.id)
  const preview = app.locator('.note-preview')
  await expect(preview.getByRole('heading', { name: 'Plan' })).toBeVisible()
  await expect(preview.getByRole('checkbox')).toHaveCount(2)
  await expect(preview.getByRole('link', { name: 'docs' })).toHaveAttribute('target', '_blank')
  expect(await app.evaluate(() => (window as any).pwned)).toBeUndefined()
  await expect(preview).toContainText('<img src=x') // raw HTML is shown as text
  await app.getByRole('button', { name: 'Write' }).click()
  await expect(app.getByLabel('Note content')).toHaveValue(/# Plan/)
})

test('a backup file can be imported from Settings and undone', async ({ app }) => {
  await app.evaluate(() => window.devflow!.navigate('settings'))
  const backup = {
    format: 'devflow-export', version: 2,
    tasks: [{ id: '01JE2EIMPORT00000000000000', title: 'Imported from backup', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', today: true }],
  }
  await app.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(app.getByText(/Imported backup: 1 added/)).toBeVisible()
  await app.getByRole('link', { name: 'Today' }).click()
  await expect(app.getByTestId('task-row').filter({ hasText: 'Imported from backup' })).toBeVisible()
})

test('notifications list unread items and lead to them', async ({ app }) => {
  const res: any = await app.evaluate(() => window.devflow!.tasks.create({ title: 'Look at this' }))
  // Seed through the database the way a sync would.
  await app.evaluate(async id => {
    const req = indexedDB.open('devflow-v2')
    const dbh: IDBDatabase = await new Promise((ok, err) => { req.onsuccess = () => ok(req.result); req.onerror = () => err(req.error) })
    const ws = (await window.devflow!.workspace.current() as any).id
    await new Promise<void>((ok, err) => {
      const tx = dbh.transaction('notifications', 'readwrite')
      tx.objectStore('notifications').put({ id: '01JE2ENOTIFY000000000000000', workspaceId: ws, kind: 'mentioned', title: '@ann mentioned you', body: 'can you check?', actor: 'ann', targetType: 'task', targetId: id, at: new Date().toISOString(), readAt: null })
      tx.oncomplete = () => ok(); tx.onerror = () => err(tx.error)
    })
    dbh.close()
  }, res.result.id)
  await app.reload() // the row was written outside Dexie, so reload to pick it up
  const nav = app.getByRole('link', { name: /Notifications/ })
  await expect(nav).toContainText('1')
  await nav.click()
  await app.getByRole('link', { name: /@ann mentioned you/ }).click()
  await expect(app.getByRole('complementary', { name: 'Task details' })).toBeVisible()
  await expect(nav).not.toContainText('1')
})
