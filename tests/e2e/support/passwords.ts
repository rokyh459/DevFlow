import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

export const go = (app: Page, page: string) => app.evaluate(p => { location.hash = `#/${p}` }, page)
export const MASTER = 'velvet otter juggles nine lamps'
export async function keyParts(app: Page) {
  const parts = app.getByLabel('Recovery key', { exact: true }).locator('span')
  await expect(parts).toHaveCount(8)
  return parts.allTextContents()
}
/** The master password for the first time. Gives the recovery key. */
export async function setUp(app: Page) {
  await go(app, 'passwords')
  await app.getByRole('button', { name: 'Set a master password' }).click()
  await app.getByLabel('New master password').fill(MASTER)
  await app.getByLabel('The same again').fill(MASTER)
  await app.getByRole('button', { name: 'Next' }).click()
  const parts = await keyParts(app)
  await app.getByLabel('Its last 2 groups').fill(parts.slice(-2).join(' ').toLowerCase())
  await app.getByText('I keep it somewhere safe').click()
  await app.getByRole('button', { name: 'Start' }).click()
  await expect(app.getByRole('heading', { name: 'No passwords yet' })).toBeVisible()
  return parts.join('-')
}
export const unlock = async (app: Page, password = MASTER) => { await app.getByLabel('Master password').fill(password); await app.getByRole('button', { name: 'Unlock' }).click() }
export const form = (app: Page): Locator => app.getByRole('dialog', { name: /password/i }).filter({ has: app.getByRole('button', { name: 'Save' }) })
export async function add(app: Page, name: string, user: string, password: string) {
  await app.locator('.page').getByRole('button', { name: /^Add/ }).first().click()
  await form(app).getByLabel('Name', { exact: true }).fill(name)
  await form(app).getByLabel('Username or email').fill(user)
  await form(app).getByLabel('Password', { exact: true }).fill(password)
  await form(app).getByRole('button', { name: 'Save' }).click()
  await expect(form(app)).toHaveCount(0)
}
export const row = (app: Page, name: string) => app.getByTestId('password-row').filter({ hasText: name })
