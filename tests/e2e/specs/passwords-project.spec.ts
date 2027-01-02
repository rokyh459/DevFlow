import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'
import { add, go, setUp } from '../support/passwords'

const window = (app: Page, name: string | RegExp) => app.getByRole('dialog', { name })
const addOne = async (app: Page, kind: string) => { await app.locator('.pw').getByRole('button', { name: 'Add', exact: true }).click(); await app.getByRole('menuitem', { name: kind,
  exact: true }).click() }
const choose = async (app: Page, dialog: string, field: string, option: string) => {
  await window(app, dialog).getByRole('combobox', { name: field }).click()
  await app.getByRole('option', { name: option }).click()
}
const save = (app: Page, name: string) => window(app, name).getByRole('button', { name: 'Save' }).click()

test('a project keeps its services, and its keys with a value for each environment', async ({ app }) => {
  await go(app, 'projects')
  await app.getByRole('button', { name: 'New project' }).first().click()
  await window(app, 'New project').getByRole('radio', { name: /No repo yet/ }).check()
  await window(app, 'New project').getByLabel('Name').fill('Shop')
  await window(app, 'New project').getByRole('button', { name: /^Create/ }).click()
  await expect(app).toHaveURL(/#\/projects\/\w+/)
  const project = new URL(app.url()).hash.split('/')[2]
  await setUp(app)
  await add(app, 'Shared admin', 'boss', 'admin-Secret-1')
  await go(app, `projects/${project}/deployments?env=development`)
  await addOne(app, 'Service')
  await choose(app, 'New service', 'Start from', 'Stripe')
  // What is seldom filled in is under More, which says what it has.
  const more = window(app, 'New service').getByRole('button', { name: 'More' })
  await expect(more).toContainText('Dashboard')
  await more.click()
  await expect(window(app, 'New service').getByLabel('Dashboard')).toHaveValue('https://dashboard.stripe.com')
  await window(app, 'New service').getByLabel('Plan').fill('Pro')
  // It starts in the environment on screen, and can be in more.
  const where = window(app, 'New service').getByRole('group', { name: 'Environments' })
  await expect(where.getByRole('button', { pressed: true })).toHaveText(['Development'])
  await where.getByRole('button', { name: 'Staging' }).click()
  await where.getByRole('button', { name: 'Production' }).click()
  await save(app, 'New service')

  await addOne(app, 'Key')
  await window(app, 'New key').getByLabel('Name', { exact: true }).fill('STRIPE_SECRET_KEY')
  await choose(app, 'New key', 'Service', 'Stripe')
  await window(app, 'New key').getByLabel('Development', { exact: true }).fill('sk_test_1')
  await window(app, 'New key').getByLabel('Production', { exact: true }).fill('sk_live_1')
  await save(app, 'New key')
  const key = app.getByTestId('key-row')
  await expect(app.getByRole('region', { name: 'Stripe' }).getByTestId('key-row')).toHaveCount(1)
  await expect(key).not.toContainText('sk_')
  await key.getByRole('button', { name: 'Show STRIPE_SECRET_KEY' }).click()
  await expect(key).toContainText('sk_test_1')
  // Another environment is hidden again until it is asked for.
  const envs = app.getByRole('group', { name: 'Environment', exact: true })
  await envs.getByRole('button', { name: 'Production' }).click()
  await expect(key).not.toContainText('sk_')
  await key.getByRole('button', { name: 'Copy STRIPE_SECRET_KEY' }).click()
  await expect(app.getByText('STRIPE_SECRET_KEY (Production) copied')).toBeVisible()
  await envs.getByRole('button', { name: 'Staging' }).click()
  // Without a value there, it is under what is elsewhere.
  await expect(key).toHaveCount(0)
  const elsewhere = app.getByRole('button', { name: 'Not in Staging' })
  await elsewhere.click()
  await expect(app.getByTestId('password-row').filter({ hasText: 'STRIPE_SECRET_KEY' })).toContainText('Development, Production')

  // A login that stands for one in Passwords has that one's values.
  await addOne(app, 'Login')
  await choose(app, 'New login', 'From Passwords', 'Shared admin')
  for (const env of ['Development', 'Production']) await window(app, 'New login').getByRole('button', { name: env }).click()
  await save(app, 'New login')
  await expect(app.getByTestId('password-row').filter({ hasText: 'Shared admin' })).toContainText('boss')

  // What is only of one environment is there only when that one is chosen.
  await addOne(app, 'Server')
  await window(app, 'New server').getByLabel('Name', { exact: true }).fill('Live box')
  await window(app, 'New server').getByRole('button', { name: 'Production' }).click()
  await window(app, 'New server').getByRole('button', { name: 'Staging' }).click()
  await save(app, 'New server')
  const box = app.getByTestId('password-row').filter({ hasText: 'Live box' })
  await expect(app.getByTestId('password-row').getByRole('button', { name: 'Stripe', exact: true })).toBeVisible()
  await expect(box).toContainText('Production')
  await elsewhere.click()
  await expect(elsewhere).toHaveAttribute('aria-expanded', 'false')
  await envs.getByRole('button', { name: 'Production' }).click()
  await expect(box).toBeVisible()

  // The service shows what belongs to it.
  await app.getByTestId('password-row').filter({ hasText: 'Stripe' }).getByRole('button', { name: 'Stripe', exact: true }).click()
  await expect(window(app, 'Stripe').getByRole('button', { name: 'STRIPE_SECRET_KEY', exact: true })).toBeVisible()
  await window(app, 'Stripe').getByRole('button', { name: 'Close' }).click()

  // Replaced, the old one shows for as long as it works.
  await envs.getByRole('button', { name: 'Production' }).click()
  await key.getByRole('button', { name: 'STRIPE_SECRET_KEY', exact: true }).click()
  await window(app, 'STRIPE_SECRET_KEY').getByRole('button', { name: 'Replace the value (Production)' }).click()
  await window(app, 'Replace STRIPE_SECRET_KEY').getByLabel('New value').fill('sk_live_2')
  await choose(app, 'Replace STRIPE_SECRET_KEY', 'The old one still works for', '7 days')
  await window(app, 'Replace STRIPE_SECRET_KEY').getByRole('button', { name: 'Replace' }).click()
  await expect(app.getByText('Old value stops in 7 days')).toBeVisible()
  await key.getByRole('button', { name: 'Show STRIPE_SECRET_KEY' }).click()
  await expect(key).toContainText('sk_live_2')

  // What it costs.
  await app.getByTestId('password-row').filter({ hasText: 'Stripe' }).getByRole('button', { name: 'Stripe', exact: true }).click()
  await window(app, 'Stripe').getByRole('button', { name: 'Edit' }).click()
  await window(app, 'Edit service').getByLabel('Price').fill('120')
  await window(app, 'Edit service').getByLabel('Currency (USD)', { exact: true }).fill('USD')
  await choose(app, 'Edit service', 'Paid', 'Yearly')
  await save(app, 'Edit service')
  await expect(app.getByText('$10.00 a month')).toBeVisible()
  await expect(app.getByText('$120.00 a year')).toBeVisible()

  if (process.env.OUT) for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 900 }); await app.waitForTimeout(500); await app.screenshot({ path: `${process.env.OUT}/full-${width}.png` })
  }
  // An environment of its own; one with values can't be removed.
  await app.getByRole('button', { name: 'Edit the environments' }).click()
  const edit = window(app, 'Environments')
  await expect(edit.getByText('In use').first()).toBeVisible()
  await edit.getByRole('button', { name: 'Remove Staging' }).click()
  await edit.getByRole('button', { name: 'Add one' }).click()
  await edit.getByLabel('Environment 3').fill('Preview')
  await save(app, 'Environments')
  await expect(envs.getByRole('button')).toHaveText([/^Development/, /^Production/, /^Preview/])
  // Its own page has only what isn't a project's.
  await go(app, 'passwords')
  await expect(app.getByTestId('password-row')).toHaveCount(1)
})
