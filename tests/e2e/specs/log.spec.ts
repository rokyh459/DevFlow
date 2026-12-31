import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const shot = async (app: Page, name: string) => {
  if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/log-${name}.png`, animations: 'disabled' })
}

test('Activity has everything that happens, or only the changes', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/routine/routines' })
  await app.evaluate(async () => { console.warn('[DevFlow] calendar:', 'Google didn’t answer') })
  await app.keyboard.press('c')
  await app.keyboard.press('t')
  const form = app.getByRole('dialog', { name: 'New task' })
  await form.getByRole('textbox', { name: /^(Title|Task|Name)/ }).first().fill('Water the plants')
  await form.getByRole('button', { name: /^(Add|Create)/ }).last().click()
  await expect(form).toHaveCount(0)
  await app.evaluate(() => { location.hash = '#/activity' })
  const added = app.locator('.feed').getByText('added task “Water the plants”')
  await expect(added).toBeVisible()
  await expect(app.getByText('Calendar: Google didn’t answer')).toBeVisible()
  await expect(app.getByText(/Sent \d+ changes?/).first()).toBeVisible()
  await shot(app, 'all')
  const show = app.getByRole('radiogroup', { name: 'Show' }).or(app.getByRole('group', { name: 'Show' }))
  await show.getByText('Changes').click()
  await expect(app.getByText('Calendar: Google didn’t answer')).toHaveCount(0)
  await expect(added).toBeVisible()
  // As it was left.
  await app.reload()
  await expect(added).toBeVisible()
  await expect(app.getByText('Calendar: Google didn’t answer')).toHaveCount(0)
  await show.getByText('Everything').click()
  await expect(app.getByText('Calendar: Google didn’t answer')).toBeVisible()
  await app.setViewportSize({ width: 390, height: 800 })
  await app.emulateMedia({ colorScheme: 'dark' })
  await shot(app, 'narrow')
  expect(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
