import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, settled, test } from '../support/fixtures'
import { go, setUp } from '../support/passwords'

const window = (app: Page, name: string) => app.getByRole('dialog', { name, exact: true })
/** Photographs, wide and narrow, light and dark, only when asked for (OUT=<folder>). */
async function shot(app: Page, name: string) {
  if (!process.env.OUT) return
  mkdirSync(process.env.OUT, { recursive: true })
  for (const [size, width] of [['wide', 1280], ['narrow', 390]] as const) for (const scheme of ['light', 'dark'] as const) {
    await app.setViewportSize({ width, height: 900 }); await app.emulateMedia({ colorScheme: scheme }); await settled(app); await app.waitForTimeout(500)
    await app.screenshot({ path: `${process.env.OUT}/${name}-${size}-${scheme}.png` })
  }
  await app.setViewportSize({ width: 1280, height: 900 }); await app.emulateMedia({ colorScheme: 'light' }); await settled(app)
}

test('each environment shows its own credentials, and a credential says and changes where it is', async ({ app }) => {
  test.slow()
  await go(app, 'projects')
  await app.getByRole('button', { name: 'New project' }).first().click()
  await app.getByRole('dialog', { name: 'New project' }).getByRole('radio', { name: /No repo yet/ }).check()
  await app.getByRole('dialog', { name: 'New project' }).getByLabel('Name').fill('Shop')
  await app.getByRole('dialog', { name: 'New project' }).getByRole('button', { name: /^Create/ }).click()
  await expect(app).toHaveURL(/#\/projects\/\w+/)
  const project = new URL(app.url()).hash.split('/')[2]
  await setUp(app)
  await go(app, `projects/${project}/deployments?env=production`)
  const add = async (kind: string) => { await app.locator('.pw').getByRole('button', { name: 'Add', exact: true }).click(); await app.getByRole('menuitem', { name: kind, exact: true }).click() }
  const saved = async (name: string) => { await app.getByRole('dialog', { name }).getByRole('button', { name: 'Save' }).click(); await expect(app.getByRole('dialog', { name })).toHaveCount(0) }
  const envs = app.getByRole('group', { name: 'Environment', exact: true }), on = (env: string) => envs.getByRole('button', { name: env }).click()
  const row = (name: string) => app.getByTestId('password-row').filter({ hasText: name }), key = (name: string) => app.getByTestId('key-row').filter({ hasText: name })

  const services = [['Google Cloud', 'Gmail access for leads (OAuth) and Google Maps on the website'], ['Laravel Cloud', 'Hosts the live API, the website, Postgres and file buckets'],
    ['Mail (SMTP)', 'Sends all email: sign-in codes, invites, invoices, reminders'], ['Mailpit (local)', 'Catches every email the app sends'], ['OpenAI', 'The website chat'], ['Railway', 'The old staging server']]
  for (const [name, about] of services) {
    await add('Service')
    const form = app.getByRole('dialog', { name: 'New service' })
    await form.getByLabel('Name', { exact: true }).fill(name)
    await form.getByLabel('What it is for').fill(about)
    if (name === 'Google Cloud') { await form.getByRole('button', { name: 'More' }).click(); await form.getByLabel('Dashboard').fill('https://console.cloud.google.com') }
    await saved('New service')
  }
  const keys = [['GOOGLE_CLIENT_ID', 'Google Cloud'], ['GOOGLE_CLIENT_SECRET', 'Google Cloud'], ['VITE_GOOGLE_MAPS_API_KEY', 'Google Cloud'],
    ['APP_KEY', 'Laravel Cloud'], ['APP_URL', 'Laravel Cloud'],
    ['HEALTH_KEY', 'Laravel Cloud'], ['REDIS_PASSWORD', 'Laravel Cloud'], ['QUEUE_REDIS_PASSWORD', 'Laravel Cloud'], ['MAIL_PASSWORD', 'Mail (SMTP)']]
  for (const [name, service] of keys) {
    await add('Key')
    const form = app.getByRole('dialog', { name: 'New key' })
    await form.getByLabel('Name', { exact: true }).fill(name)
    await form.getByRole('combobox', { name: 'Service' }).click()
    await app.getByRole('option', { name: service }).click()
    if (name === 'GOOGLE_CLIENT_ID') for (const env of ['Development', 'Production']) await form.getByLabel(env, { exact: true }).fill(`id-${env}`)
    if (name.startsWith('MAIL')) await form.getByLabel('Production', { exact: true }).fill('mail-secret')
    await saved('New key')
  }

  // Where it is, is changed in its window, at once.
  await row('Mailpit').getByRole('button', { name: 'Mailpit (local)', exact: true }).click()
  const where = window(app, 'Mailpit (local)').getByRole('group', { name: 'Environments' })
  await expect(where.getByRole('button', { pressed: true })).toHaveText(['Production'])
  // The last one stays: it has to be somewhere.
  await where.getByRole('button', { name: 'Production' }).click({ force: true })
  await expect(where.getByRole('button', { pressed: true })).toHaveText(['Production'])
  await where.getByRole('button', { name: 'Development' }).click()
  await expect(where.getByRole('button', { pressed: true })).toHaveText(['Development', 'Production'])
  await where.getByRole('button', { name: 'Production' }).click()
  await expect(where.getByRole('button', { pressed: true })).toHaveText(['Development'])
  await window(app, 'Mailpit (local)').getByRole('button', { name: 'Close' }).click()
  await expect(row('Mailpit')).toBeHidden()
  await shot(app, 'card')

  await app.setViewportSize({ width: 390, height: 900 })
  await expect(key('GOOGLE_CLIENT_ID').getByRole('button', { name: 'Show GOOGLE_CLIENT_ID' }).locator('svg')).toBeVisible()
  await app.setViewportSize({ width: 1280, height: 900 })

  // Searching also finds what is elsewhere.
  await app.getByLabel('Find a credential').fill('mailpit')
  await expect(row('Mailpit')).toContainText('Development')
  await shot(app, 'found')
  await app.getByLabel('Find a credential').fill('')
  await on('Development')
  await expect(row('Mailpit')).toBeVisible()
  await expect(row('Railway')).toBeHidden()
  await expect(key('GOOGLE_CLIENT_ID')).toBeVisible()
  // Without any value, it goes with its service.
  await expect(key('GOOGLE_CLIENT_SECRET')).toHaveCount(0)
  await shot(app, 'card-development')

  await on('Production')
  await row('Google Cloud').getByRole('button', { name: 'Google Cloud', exact: true }).click()
  await expect(window(app, 'Google Cloud').getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', /console\.cloud\.google\.com/)
  await expect(window(app, 'Google Cloud').getByTestId('password-row').filter({ hasText: 'GOOGLE_CLIENT_ID' })).toContainText('Development, Production')
  await expect(window(app, 'Google Cloud').getByTestId('password-row').filter({ hasText: 'GOOGLE_CLIENT_SECRET' })).toContainText('Not set')
  await shot(app, 'service')
  await window(app, 'Google Cloud').getByRole('button', { name: 'Close' }).click()

  // A value that isn't there is added from its line.
  await key('GOOGLE_CLIENT_ID').getByRole('button', { name: 'GOOGLE_CLIENT_ID', exact: true }).click()
  await expect(window(app, 'GOOGLE_CLIENT_ID').getByText('Not set')).toHaveCount(1)
  await shot(app, 'key')
  await window(app, 'GOOGLE_CLIENT_ID').getByRole('button', { name: 'Add the value (Staging)' }).click()
  await window(app, 'Set GOOGLE_CLIENT_ID').getByLabel('Value', { exact: true }).fill('id-Staging')
  await window(app, 'Set GOOGLE_CLIENT_ID').getByRole('button', { name: 'Save' }).click()
  await expect(window(app, 'Set GOOGLE_CLIENT_ID')).toHaveCount(0)
  await on('Staging')
  await key('GOOGLE_CLIENT_ID').getByRole('button', { name: 'Show GOOGLE_CLIENT_ID' }).click()
  await expect(key('GOOGLE_CLIENT_ID')).toContainText('id-Staging')
  await shot(app, 'card-staging')
  // And from the list.
  await on('Production')
  await expect(app.getByRole('region', { name: 'Google Cloud' })).toContainText('1 of 3 set')
  await key('GOOGLE_CLIENT_SECRET').getByRole('button', { name: 'Add a value to GOOGLE_CLIENT_SECRET' }).click()
  await expect(window(app, 'Set GOOGLE_CLIENT_SECRET').getByRole('combobox', { name: 'Environment' })).toContainText('Production')
})
