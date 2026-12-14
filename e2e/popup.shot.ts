import { test } from './fixtures'

/** Not part of the test suite (no .spec): renders the popup's screens for design review. SHOTS=1 OUT=<dir> npx playwright test popup */
const OUT = process.env.OUT ?? 'test-results/popup'

test('popup screens', async ({ context, extensionId, app }) => {
  test.setTimeout(120_000)
  const ids = await app.evaluate(async () => {
    const d = window.devflow!
    const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
    const p1: any = ((await d.projects.create({ name: 'DevFlow v2', status: 'Active', color: 'oklch(0.6 0.18 300)', repoFullName: 'facebook/react' })) as any).result
    const p2: any = ((await d.projects.create({ name: 'Billing service', status: 'Planning', color: 'oklch(0.65 0.14 155)' })) as any).result
    await d.projects.create({ name: 'Personal site', status: 'On Hold' })
    const tasks = [
      { title: 'Field-level merge for sync conflicts', projectId: p1.id, priority: 'High', status: 'In Progress', today: true },
      { title: 'Write AGENTS.md generator', projectId: p1.id, status: 'Done', today: true },
      { title: 'Review PR #88: popup capture', projectId: p1.id, dueDate: day(0), priority: 'Urgent' },
      { title: 'Rotate the Stripe test keys', projectId: p2.id, dueDate: day(-2) },
      { title: 'Design the invoice PDF layout', projectId: p2.id, dueDate: day(3) },
      { title: 'Retry with backoff on 422 from GitHub', projectId: p1.id, status: 'In Review', dueDate: day(5) },
    ]
    for (const t of tasks) await d.tasks.create(t)
    await d.call('task.capture', { title: 'How Linear does keyboard shortcuts', sourceUrl: 'https://linear.app/docs' })
    await d.call('task.capture', { title: 'Try oklch() for the chart palette' })
    await d.bugs.create({ title: 'Sync fails when the repo is empty', projectId: p1.id, severity: 'Critical' })
    await d.bugs.create({ title: 'Popup flashes white in dark mode', projectId: p1.id, severity: 'Minor' })
    await d.notes.create({ title: 'Sync design', projectId: p1.id, content: '# Sync\n\nThree-way merge per field, base kept locally.' })
    await d.notes.create({ title: 'Standup notes', content: 'Shipped the engine. Next: settings UI.' })
    const first: any = (await d.query({ type: 'task', search: 'Field-level' }))[0]
    await d.call('timer.start', { taskId: first.id })
    const ws = ((await d.workspace.current()) as any).id
    const req = indexedDB.open('devflow-v2')
    const dbh: IDBDatabase = await new Promise(ok => { req.onsuccess = () => ok(req.result) })
    const tx = dbh.transaction('notifications', 'readwrite')
    tx.objectStore('notifications').put({ id: '01JSHOTFOCUSDONE0000000000', workspaceId: ws, kind: 'focus', title: '25 minutes of focus done', body: '“Write AGENTS.md generator”. Nice focus! Stand up, stretch, and drink some water. Up next: Review PR #88: popup capture', actor: null, targetType: 'task', targetId: null, at: new Date().toISOString(), readAt: null })
    await new Promise(ok => { tx.oncomplete = ok })
    dbh.close()
    return { task: first.id, project: p1.id }
  })

  const popup = await context.newPage()
  const tab = (name: string) => popup.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name })
  await popup.setViewportSize({ width: 400, height: 600 })
  for (const theme of ['light', 'dark']) {
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await popup.evaluate(t => { localStorage.setItem('devflow-theme', t); localStorage.removeItem('devflow-popup-stack') }, theme)
    await popup.reload()
    const shot = (name: string) => popup.waitForTimeout(450).then(() => popup.screenshot({ path: `${OUT}/${theme}-${name}.png` }))
    await tab('Today').click()
    await shot('1-today')
    await tab('Inbox').click()
    await shot('2-inbox')
    await tab('Projects').click()
    await shot('3-projects')
    await popup.getByRole('button', { name: 'Open project DevFlow v2' }).click()
    await shot('4-project')
    await tab('Code').click()
    await shot('5-code')
    await tab('Notes').click()
    await shot('6-notes')
    await tab('Today').click()
    await popup.getByRole('button', { name: 'Open Field-level merge for sync conflicts' }).click()
    await shot('7-task')
    await popup.getByRole('button', { name: 'Back', exact: true }).click()
    await popup.getByRole('button', { name: 'Open Review PR #88: popup capture' }).click()
    await popup.getByRole('button', { name: 'Focus…' }).click()
    await shot('9-focus-pick')
    await popup.getByRole('button', { name: /^Focus \d+ min$/ }).click()
    await popup.waitForTimeout(1500)
    await shot('10-focus-running')
    await popup.getByRole('region', { name: 'Timer' }).getByRole('button', { name: 'Pause' }).click()
    await popup.getByRole('button', { name: 'Back', exact: true }).click()
    await popup.keyboard.press('/')
    await popup.getByLabel('Search everything').fill('sync')
    await shot('8-search')
  }
  void ids
})
