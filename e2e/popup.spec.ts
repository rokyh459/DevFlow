import { test, expect } from './fixtures'

/** The toolbar popup manages work on its own: capture, triage, edit tasks, projects, bugs and notes. */
test('popup: capture, triage and edit without the full app', async ({ context, extensionId, app }) => {
  // Seed through the agent API of the full page (same database).
  await app.evaluate(async () => {
    const d = window.devflow!
    await d.projects.create({ name: 'Billing service', status: 'Active' })
  })

  const popup = await context.newPage()
  const tab = (name: string) => popup.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name })
  const errors: string[] = []
  popup.on('pageerror', e => errors.push(e.message))
  await popup.setViewportSize({ width: 400, height: 600 })
  await popup.goto(`chrome-extension://${extensionId}/popup.html`)

  // Capture to Inbox; the Inbox tab badge and list show it.
  const capture = popup.getByLabel(/New task in Inbox/)
  await capture.fill('Rotate the Stripe keys !high')
  await capture.press('Enter')
  await expect(popup.getByText(/Added “Rotate the Stripe keys”/)).toBeVisible()
  await tab('Inbox').click()
  const row = popup.getByRole('button', { name: 'Open Rotate the Stripe keys' })
  await expect(row).toBeVisible()

  // Sort it into Today from the row.
  await popup.getByRole('button', { name: 'Move to Today' }).click()
  await expect(row).toBeHidden()
  await tab('Today').click()
  await expect(row).toBeVisible()

  // Open it, move it to the project, then time it: pause and resume keep counting; only Reset goes back to 0:00.
  await row.click()
  await popup.getByRole('combobox', { name: 'Project' }).click()
  await popup.getByRole('option', { name: 'Billing service' }).click()
  const clock = popup.getByRole('region', { name: 'Timer' })
  const counter = clock.locator('.p-clock-time')
  await clock.getByRole('button', { name: 'Start timer' }).click()
  await popup.waitForTimeout(2200)
  await clock.getByRole('button', { name: 'Pause' }).click()
  const paused = await counter.textContent()
  expect(paused).not.toBe('0:00')
  await clock.getByRole('button', { name: 'Resume' }).click()
  await popup.waitForTimeout(1200)
  const resumed = await counter.textContent()
  expect(resumed! > paused!).toBe(true) // kept counting from where it paused
  await clock.getByRole('button', { name: 'Pause' }).click()
  await clock.getByRole('button', { name: /Reset the counter/ }).click()
  await expect(counter).toHaveText('0:00')
  await expect(clock.getByRole('button', { name: 'Start timer' })).toBeVisible()

  // Focus for a length of my own choosing; it counts down.
  await clock.getByRole('button', { name: 'Focus…' }).click()
  await clock.getByLabel('Focus minutes').fill('7')
  await clock.getByRole('button', { name: 'Focus 7 min' }).click()
  await expect(clock.getByText(/Left of 7 min focus/)).toBeVisible()
  await clock.getByRole('button', { name: 'Pause' }).click()
  await popup.getByRole('button', { name: 'Back', exact: true }).click()

  // The project screen lists it and takes a bug.
  await tab('Projects').click()
  await popup.getByRole('button', { name: 'Open project Billing service' }).click()
  await expect(popup.getByRole('button', { name: 'Open Rotate the Stripe keys' })).toBeVisible()
  await popup.getByRole('button', { name: /Bugs · 0/ }).click()
  const bugInput = popup.getByLabel('Report a bug in this project')
  await bugInput.fill('Webhook retries double-charge')
  await bugInput.press('Enter')
  await expect(popup.getByRole('button', { name: 'Open bug Webhook retries double-charge' })).toBeVisible()

  // Notes: create and write one.
  await tab('Notes').click()
  await popup.getByRole('button', { name: 'New', exact: true }).click()
  await popup.getByLabel('Note title').fill('Deploy steps')
  await popup.getByLabel('Note', { exact: true }).fill('1. npm run build:extension')
  await expect(popup.getByText('Saved')).toBeVisible({ timeout: 5000 })

  // Search finds all of it.
  await popup.getByRole('button', { name: 'Back', exact: true }).click()
  await popup.keyboard.press('/')
  await popup.getByLabel('Search everything').fill('stripe')
  await expect(popup.getByRole('button', { name: 'Open task Rotate the Stripe keys' })).toBeVisible()

  const saved = await app.evaluate(async () => {
    const d = window.devflow!
    const [task] = await d.query({ type: 'task', search: 'Rotate the Stripe' }) as any[]
    const [project] = await d.query({ type: 'project', search: 'Billing' }) as any[]
    const notes = await d.query({ type: 'note', search: 'Deploy steps' }) as any[]
    return { task, projectId: project.id, note: notes[0] }
  })
  expect(saved.task.priority).toBe('High')
  expect(saved.task.today).toBe(true)
  expect(saved.task.inbox).toBe(false)
  expect(saved.task.projectId).toBe(saved.projectId)
  expect(saved.note.content).toBe('1. npm run build:extension')
  expect(errors).toEqual([])
})
