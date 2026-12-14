import { test, expect } from './fixtures'

/**
 * The end of a focus session reaches you with every DevFlow page closed: the alarm is armed when the session starts,
 * the background worker ends the session, and the reminder appears (desktop notification, or the reminder window
 * when Chrome can't show one), with ✓ on the toolbar icon.
 */
test('focus reminder arrives with DevFlow closed', async ({ context, extensionId, app }) => {
  const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')

  // Start a 3-minute focus from the popup and close it at once, as people do.
  await app.evaluate(async () => { await window.devflow!.tasks.create({ title: 'Write the release notes', today: true }) })
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)
  await popup.getByRole('button', { name: 'Open Write the release notes' }).click()
  await popup.getByRole('button', { name: 'Focus…' }).click()
  await popup.getByLabel('Focus minutes').fill('3')
  await popup.getByRole('button', { name: 'Focus 3 min' }).click()
  await expect(popup.getByText(/Left of 3 min focus/)).toBeVisible()
  await popup.close()

  // The alarm was armed for ~3 minutes from now, and the icon counts down.
  const alarm = await sw.evaluate(() => chrome.alarms.get('devflow-focus'))
  expect(alarm).toBeTruthy()
  expect(alarm!.scheduledTime - Date.now()).toBeGreaterThan(2 * 60_000)
  await expect.poll(() => sw.evaluate(() => chrome.action.getBadgeText({}))).toMatch(/^[1-3]m$/)

  // Jump time: make the session due, close every DevFlow page, and let the alarm fire.
  await app.evaluate(async () => {
    const req = indexedDB.open('devflow-v2')
    const dbh: IDBDatabase = await new Promise(ok => { req.onsuccess = () => ok(req.result) })
    const store = dbh.transaction('timeEntries', 'readwrite').objectStore('timeEntries')
    const all: any[] = await new Promise(ok => { const r = store.getAll(); r.onsuccess = () => ok(r.result) })
    for (const e of all.filter(e => e.kind === 'focus' && !e.endAt)) store.put({ ...e, startAt: new Date(Date.now() - 4 * 60_000).toISOString() })
    dbh.close()
  })
  await app.close()
  await sw.evaluate(() => chrome.alarms.create('devflow-focus', { when: Date.now() + 300 }))

  await expect.poll(() => sw.evaluate(() => chrome.action.getBadgeText({})), { timeout: 10_000 }).toBe('✓')
  // A desktop notification when Chrome may show one; otherwise the reminder window opens.
  const level = await sw.evaluate(() => chrome.notifications.getPermissionLevel())
  if (level === 'granted') {
    await expect.poll(() => sw.evaluate(async () => Object.keys(await chrome.notifications.getAll()).filter(id => id.startsWith('devflow-focus|')).length)).toBe(1)
  } else {
    await expect.poll(() => context.pages().some(p => p.url().includes('popup.html?reminder=1'))).toBe(true)
  }

  // Opening the popup shows the banner; "+5 min" starts the next session and clears the ✓.
  const again = await context.newPage()
  await again.goto(`chrome-extension://${extensionId}/popup.html`)
  await expect(again.getByRole('alert')).toContainText('3 minutes of focus done')
  await again.getByRole('button', { name: '+5 min' }).click()
  await expect(again.getByRole('button', { name: /^Focus 4:5\d left on/ })).toBeVisible()
  await expect(again.getByRole('alert')).toBeHidden()
})

test('with notifications blocked, the reminder opens a DevFlow window instead', async ({ context, app }) => {
  const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  await sw.evaluate(() => { (chrome.notifications as any).getPermissionLevel = async () => 'denied' })
  await app.evaluate(async () => {
    const d = window.devflow!
    const task: any = ((await d.tasks.create({ title: 'Blocked notifications', today: true })) as any).result
    await d.call('timer.start', { taskId: task.id, kind: 'focus', minutes: 1 })
    const req = indexedDB.open('devflow-v2')
    const dbh: IDBDatabase = await new Promise(ok => { req.onsuccess = () => ok(req.result) })
    const store = dbh.transaction('timeEntries', 'readwrite').objectStore('timeEntries')
    const all: any[] = await new Promise(ok => { const r = store.getAll(); r.onsuccess = () => ok(r.result) })
    for (const e of all.filter(e => e.kind === 'focus' && !e.endAt)) store.put({ ...e, startAt: new Date(Date.now() - 2 * 60_000).toISOString() })
    dbh.close()
  })
  await app.close()
  const opened = context.waitForEvent('page', { predicate: p => p.url().includes('popup.html?reminder=1') })
  await sw.evaluate(() => chrome.alarms.create('devflow-focus', { when: Date.now() + 300 }))
  const reminder = await opened
  await expect(reminder.getByRole('alert')).toContainText('1 minute of focus done')
})
