import { expect, test } from '../support/fixtures'
import { FakeGoogle } from '../support/fakeGoogle'

/** DevFlow's own work tied to Google, against a fake Google: what is done is really asked of it. */
const go = (page: import('@playwright/test').Page, path: string) => page.evaluate(h => { location.hash = `#/${h}` }, path)
async function newProject(app: import('@playwright/test').Page, name: string) {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toContainText(name)
  await expect(dialog).toHaveCount(0)
  return app.evaluate(() => location.hash.split('/')[2])
}
async function pickInForm(app: import('@playwright/test').Page, option: string, submit: string) {
  const dialog = app.getByRole('dialog')
  await dialog.getByLabel('Project').click()
  await app.getByRole('option', { name: option }).click()
  await dialog.getByRole('button', { name: submit }).click()
  await expect(dialog).toHaveCount(0)
}

test('mail: a conversation becomes a task that links back, and is filed under the project', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app)
  await app.reload()
  await newProject(app, 'Relay')

  await go(app, 'google/gmail/inbox/t1')
  await app.getByRole('button', { name: 'Task', exact: true }).click()
  await app.getByRole('menuitem', { name: 'Make a task' }).click()
  const dialog = app.getByRole('dialog', { name: 'Make a task' })
  await expect(dialog.getByLabel('Title')).toHaveValue('Moving your webhooks to Relay')
  await dialog.getByRole('button', { name: 'Make task' }).click()
  await expect(app.locator('.g-devflow-list')).toContainText('Moving your webhooks to Relay')

  await app.getByRole('region', { name: 'In DevFlow' }).getByRole('button', { name: 'Add to project' }).click()
  await pickInForm(app, 'Relay', 'Add to project')
  await expect(app.locator('.g-devflow-list')).toContainText('Project')
  await expect.poll(() => google.labels.find(l => l.name === 'DevFlow/Relay')?.id).toBeTruthy()
  const label = google.labels.find(l => l.name === 'DevFlow/Relay')!.id
  await expect.poll(() => google.mails.filter(m => m.threadId === 't1').every(m => m.labelIds.includes(label))).toBe(true)
})

test('calendar: a meeting put in a project shows on its overview, and time is planned for a task', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app)
  await app.reload()
  const id = await newProject(app, 'Relay')
  const call = google.events.find(e => e.summary === 'Launch call')!

  await go(app, `google/calendar?view=list&event=${call.id}&cal=ana@example.com`)
  await app.getByRole('button', { name: 'Add to project' }).click()
  await pickInForm(app, 'Relay', 'Add to project')
  await expect(app.locator('.g-devflow-list')).toContainText('Relay')
  await go(app, `projects/${id}`)
  await expect(app.getByRole('heading', { name: 'Calendar' })).toBeVisible()
  // The event comes along to the project, until it's closed.
  await app.locator('.win').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(app.locator('.win')).toHaveCount(0)
  await expect(app.getByText('Launch call', { exact: true })).toBeVisible()

  await go(app, `projects/${id}/tasks`)
  await app.getByPlaceholder(/Add a task/).fill('Write the changelog')
  await app.keyboard.press('Enter')
  await app.getByRole('button', { name: 'Open Write the changelog' }).click()
  await app.getByRole('button', { name: 'Plan time' }).click()
  await app.getByRole('dialog', { name: 'Plan time' }).getByRole('button', { name: 'Plan time' }).click()
  await expect.poll(() => google.events.find(e => e.summary?.endsWith('Write the changelog'))?.extendedProperties?.private?.devflowTask).toBeTruthy()
})

test('due dates go into the DevFlow calendar once it is turned on', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app, { scopes: ['drive.file', 'calendar.events', 'calendar.calendarlist.readonly', 'calendar.app.created', 'gmail.modify', 'drive'] })
  await app.setViewportSize({ width: 1440, height: 900 })
  await app.reload()
  const id = await newProject(app, 'Relay')
  await go(app, `projects/${id}/tasks`)
  await app.getByPlaceholder(/Add a task/).fill('Ship 1.0 due:tomorrow')
  await app.keyboard.press('Enter')
  await go(app, 'google/calendar?view=month')
  await app.getByRole('checkbox', { name: 'Also in Google Calendar' }).click()
  await expect(app.getByText(/1 date in Google/)).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => google.calendars.length, { timeout: 15_000 }).toBe(1)
  await expect.poll(() => google.events.some(e => e.cal === google.calendars[0].id && e.extendedProperties?.private?.devflowItem?.startsWith('task:')), { timeout: 15_000 }).toBe(true)
})

test('a second browser uses the same DevFlow calendar, with each date in it once', async ({ app, context }) => {
  const scopes = ['drive.file', 'calendar.events', 'calendar.calendarlist.readonly', 'calendar.app.created', 'gmail.modify', 'drive']
  const turnOn = async (page: import('@playwright/test').Page) => {
    await go(page, 'google/calendar?view=month')
    await page.getByRole('checkbox', { name: 'Also in Google Calendar' }).click()
    await expect(page.getByText(/1 date in Google/)).toBeVisible({ timeout: 15_000 })
  }
  const google = new FakeGoogle()
  await google.connect(context, app, { scopes })
  await app.setViewportSize({ width: 1440, height: 900 })
  await app.reload()
  const id = await newProject(app, 'Relay')
  await go(app, `projects/${id}/tasks`)
  await app.getByPlaceholder(/Add a task/).fill('Ship 1.0 due:tomorrow')
  await app.keyboard.press('Enter')
  await turnOn(app)
  await app.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now' }))

  const { launch, extensionIdOf, signIn } = await import('../support/fixtures')
  const other = await launch()
  try {
    const page = await other.newPage()
    await page.setViewportSize({ width: 1440, height: 900 })
    await signIn(page, await extensionIdOf(other))
    await google.connect(other, page, { scopes })
    await page.reload()
    await turnOn(page)
    expect(google.calendars).toHaveLength(1)
    expect(google.events.filter(e => e.extendedProperties?.private?.devflowItem)).toHaveLength(1)
  } finally { await other.close() }
})

test('a project exports to Google Sheets, and ⌘K finds mail', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app)
  await app.reload()
  await newProject(app, 'Relay')
  await app.getByRole('button', { name: 'Project actions' }).click()
  await app.getByRole('menuitem', { name: 'Export to Google Sheets' }).click()
  await expect.poll(() => Object.keys(google.tabs).length).toBe(1)
  const tabs = Object.values(google.tabs)[0]
  expect(Object.keys(tabs)).toEqual(['Tasks', 'Milestones'])
  await expect.poll(() => tabs.Tasks?.[0]?.[0]).toBe('Key') // made first, filled in after

  await app.keyboard.press('Control+k')
  await app.getByRole('combobox', { name: 'Search or run a command' }).fill('Marisol')
  await expect(app.getByRole('option', { name: /Moving your webhooks/ })).toBeVisible()
})

test('drive: a file that is in a project offers the way there, not to add it again', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app)
  await app.reload()
  const project = await newProject(app, 'Relay')
  await go(app, 'google/drive')
  const menu = app.getByRole('button', { name: 'More for “receiver-logs.csv”' })
  await menu.click()
  await app.getByRole('menuitem', { name: 'Add to project…' }).click()
  await pickInForm(app, 'Relay', 'Add to project')
  await expect(app.locator('.g-in-project')).toHaveText('Relay')
  await menu.click()
  await expect(app.getByRole('menuitem', { name: 'Open in Google' })).toBeVisible()
  await expect(app.getByRole('menuitem', { name: 'Add to project…' })).toHaveCount(0)
  await app.getByRole('menuitem', { name: 'Open in Relay' }).click()
  await expect.poll(() => app.evaluate(() => location.hash)).toContain(`projects/${project}/docs/`)
})
