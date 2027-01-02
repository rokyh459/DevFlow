import { expect, test } from '../support/fixtures'
import { form, go, row, setUp } from '../support/passwords'

test('categories are offered from the start, and only the one a password is in is saved', async ({ app }) => {
  await setUp(app)
  await go(app, 'settings/passwords')
  await expect(app.getByRole('button', { name: 'Add a category' })).toBeVisible()
  await expect(app.locator('.pw-chips button')).toHaveCount(0)
  await go(app, 'passwords')
  await app.locator('.page').getByRole('button', { name: /^Add/ }).first().click()
  await form(app).getByLabel('Name', { exact: true }).fill('Hushmail')
  await form(app).getByLabel('Category', { exact: true }).click()
  await app.getByRole('option', { name: 'Work' }).click()
  await expect(form(app).getByLabel('Category', { exact: true })).toContainText('Work')
  await form(app).getByRole('button', { name: 'Save' }).click()
  await expect(row(app, 'Hushmail')).toBeVisible()
  await go(app, 'settings/passwords')
  await expect(app.locator('.pw-chips button')).toHaveText([/Work/])
})
