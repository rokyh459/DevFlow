import { test } from './fixtures'

/** Not part of the test suite (no .spec): renders every main screen for design review. SHOTS=1 OUT=<dir> npx playwright test */
const OUT = process.env.OUT ?? 'test-results/screens'

test('screens', async ({ app }) => {
  test.setTimeout(180_000)
  await app.evaluate(async () => {
    const d = window.devflow!
    const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
    const p1: any = ((await d.projects.create({ name: 'DevFlow v2', description: 'GitHub-backed rewrite with agent API', status: 'Active', repoFullName: 'facebook/react' })) as any).result
    const p2: any = ((await d.projects.create({ name: 'Billing service', description: 'Stripe webhooks and invoices', status: 'Planning' })) as any).result
    await d.projects.create({ name: 'Personal site', status: 'On Hold' })
    const m: any = ((await d.milestones.create({ title: 'Public beta', projectId: p1.id, dueDate: day(20), status: 'Active' })) as any).result
    await d.milestones.create({ title: 'Invoices v1', projectId: p2.id, dueDate: day(45) })
    const tasks = [
      { title: 'Field-level merge for sync conflicts', projectId: p1.id, priority: 'High', status: 'In Progress', today: true, milestoneId: m.id },
      { title: 'Write AGENTS.md generator', projectId: p1.id, status: 'Done', today: true, milestoneId: m.id },
      { title: 'Review PR #88: popup capture', projectId: p1.id, dueDate: day(0), priority: 'Urgent' },
      { title: 'Rotate the Stripe test keys', projectId: p2.id, dueDate: day(-2) },
      { title: 'Design the invoice PDF layout', projectId: p2.id, dueDate: day(3), status: 'Todo' },
      { title: 'Benchmark Dexie liveQuery with 10k tasks', projectId: p1.id, status: 'Backlog', priority: 'Low' },
      { title: 'Retry with backoff on 422 from GitHub', projectId: p1.id, status: 'In Review', dueDate: day(5), milestoneId: m.id },
      { title: 'Blocked: waiting on API access from finance', projectId: p2.id, status: 'Blocked' },
    ]
    for (const t of tasks) await d.tasks.create(t)
    await d.call('task.capture', { title: 'How Linear does keyboard shortcuts', sourceUrl: 'https://linear.app/docs' })
    await d.call('task.capture', { title: 'Try oklch() for the chart palette' })
    await d.bugs.create({ title: 'Sync fails when the repo is empty', projectId: p1.id, severity: 'Critical' })
    await d.bugs.create({ title: 'Popup flashes white in dark mode', projectId: p1.id, severity: 'Minor' })
    await d.notes.create({ title: 'Sync design', kind: 'doc', projectId: p1.id, content: '# Sync\n\nThree-way merge per field, base kept locally.\n\n- push: one commit\n- pull: blobs by sha', tags: ['design'] })
    await d.notes.create({ title: 'Standup notes', content: 'Shipped the engine. Next: settings UI.' })
    await d.snippets.create({ title: 'Load the unpacked build', language: 'bash', content: 'npm run build:extension\n# chrome://extensions → Load unpacked → dist-extension' })
    const start = (h: number) => new Date(Date.now() - h * 36e5).toISOString()
    await d.timeEntries.create({ projectId: p1.id, startAt: start(26), endAt: start(24.5), kind: 'manual' })
    await d.timeEntries.create({ projectId: p2.id, startAt: start(5), endAt: start(4.2), kind: 'timer' })
    const first: any = (await d.query({ type: 'task', search: 'Field-level' }))[0]
    await d.call('timer.start', { taskId: first.id })
  })
  // A note with Markdown, and notifications as a sync would leave them.
  const note: any = await app.evaluate(async () => ((await window.devflow!.notes.create({
    title: 'Release checklist', kind: 'doc',
    content: '## Before\n\n- [x] Bump the version in `package.json`\n- [ ] Run `npm run test:e2e`\n\n## Ship\n\n1. Build with `npm run build:extension`\n2. Upload **dist-extension** to the store\n\n> Tokens never go in the repo.\n\n```sh\nnpm run build:extension\n```',
  })) as any).result)
  await app.evaluate(async () => {
    const ws = ((await window.devflow!.workspace.current()) as any).id
    const req = indexedDB.open('devflow-v2')
    const dbh: IDBDatabase = await new Promise(ok => { req.onsuccess = () => ok(req.result) })
    const tx = dbh.transaction('notifications', 'readwrite')
    const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
    const rows = [
      { kind: 'mentioned', title: '@ann mentioned you', body: 'Can you check the retry logic before Friday?', actor: 'ann', at: at(4), readAt: null },
      { kind: 'assigned', title: 'Assigned to you', body: 'Design the invoice PDF layout', actor: 'bob', at: at(50), readAt: null },
      { kind: 'review', title: 'Repo changes need your review', body: '1 change from people without permission was held back.', actor: 'guest', at: at(180), readAt: at(100) },
      { kind: 'focus', title: '25 minutes of focus done', body: '“Field-level merge for sync conflicts”. Take a short break.', actor: null, at: at(300), readAt: at(290) },
    ]
    rows.forEach((r, i) => tx.objectStore('notifications').put({ id: `01JSHOTNOTIFY00000000000${i}`, workspaceId: ws, targetType: 'sync', targetId: null, ...r }))
    await new Promise(ok => { tx.oncomplete = ok })
    dbh.close()
  })
  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
  const pages = ['today', 'inbox', 'projects', 'roadmap', 'bugs', 'notes', 'repos', 'issues', 'time', 'reports', 'notifications', 'activity', 'settings']
  const firstProject: any = await app.evaluate(async () => (await window.devflow!.query({ type: 'project', search: 'DevFlow v2' }))[0])
  const task: any = await app.evaluate(async () => (await window.devflow!.query({ type: 'task', search: 'Field-level' }))[0])
  const shots: [string, string][] = [
    ...pages.map(p => [p, `#/${p}`] as [string, string]),
    ['project-tasks', `#/projects/${firstProject.id}`],
    ['project-board', `#/projects/${firstProject.id}/board`],
    ['task-detail', `#/today?task=${task.id}`],
    ['note-preview', `#/notes/${note.id}`],
  ]
  for (const theme of ['light', 'dark']) {
    await app.evaluate(t => { localStorage.setItem('devflow-theme', t); document.documentElement.dataset.theme = t }, theme)
    for (const [w, h, tag] of [[1280, 800, 'wide'], [390, 760, 'narrow']] as const) {
      await app.setViewportSize({ width: w, height: h })
      for (const [name, hash] of shots) {
        await app.evaluate(hh => { location.hash = hh }, hash)
        await app.waitForTimeout(350)
        await app.screenshot({ path: `${OUT}/${theme}-${tag}-${name}.png` })
      }
    }
  }
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.evaluate(() => { localStorage.setItem('devflow-theme', 'light'); document.documentElement.dataset.theme = 'light'; location.hash = '#/today' })
  await app.keyboard.press('Control+k')
  await app.keyboard.type('sync')
  await app.waitForTimeout(300)
  await app.screenshot({ path: `${OUT}/light-wide-palette.png` })
})
