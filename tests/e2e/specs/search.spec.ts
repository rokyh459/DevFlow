import type { Page } from '@playwright/test'
import { FakeGoogle, SCOPES } from '../support/fakeGoogle'
import { expect, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** ⌘K: one window that finds everything. */

const shot = async (app: Page, name: string) => { if (process.env.SEARCH_SHOTS) await app.screenshot({ path: `${process.env.SEARCH_SHOTS}/${name}.png`, animations: 'disabled' }) }
const win = (app: Page) => app.getByRole('dialog', { name: 'Search' })
const field = (app: Page) => app.getByRole('combobox', { name: 'Search or run a command' })
const group = (app: Page, name: string) => win(app).getByRole('listbox').getByRole('group', { name, exact: true })

test.describe('with work in it', () => {
  // Before the app signs in, so it all arrives with the first backup.
  test.beforeEach(async ({ github }) => { await seed(github) })

  test('finds records by name, key and text, GitHub and Google, and opens them', async ({ app, github, context }) => {
    test.setTimeout(120_000)
    const google = new FakeGoogle()
    await google.connect(context, app, { services: ['drive', 'docs', 'calendar', 'gmail', 'photos', 'contacts'], scopes: [...SCOPES, 'drive', 'contacts.readonly', 'contacts.other.readonly'] })
    github.me.found.issues = [{ repository_url: 'https://api.github.com/repos/elsewhere/lib', number: 9, title: 'Retry on a closed socket', state: 'open', user: { login: 'octo' }, labels: [], html_url: 'https://github.com/elsewhere/lib/issues/9', updated_at: new Date().toISOString() }]
    github.me.found.repositories = [{ full_name: 'octo/retry-kit', description: 'Backoff helpers', html_url: 'https://github.com/octo/retry-kit', private: true }]
    await app.reload()
    await expect(app.getByRole('link', { name: 'Relay' }).first()).toBeVisible()
    await app.keyboard.press('ControlOrMeta+k')
    await expect(field(app)).toBeFocused()
    await expect(group(app, 'Recent').getByRole('option')).toHaveCount(5)
    await shot(app, 'empty')

    await field(app).fill('retry')
    await expect(group(app, 'Tasks').getByRole('option', { name: /Retry failed deliveries with backoff/ })).toBeVisible()
    for (const kind of ['Docs', 'Pull requests', 'Branches', 'Issues', 'Repositories', 'Create']) await expect(group(app, kind)).toBeVisible()
    await expect(group(app, 'Issues')).toContainText('elsewhere/lib#9')
    // What is the person's own is asked for, not all of GitHub.
    expect(github.me.searched.some(q => /involves/.test(decodeURIComponent(q)))).toBe(true)
    await shot(app, 'retry')
    await app.emulateMedia({ colorScheme: 'dark' }); await shot(app, 'retry-dark')
    await app.setViewportSize({ width: 390, height: 844 }); await shot(app, 'retry-narrow')
    await app.setViewportSize({ width: 1280, height: 720 }); await app.emulateMedia({ colorScheme: 'light' })
    // One kind by itself.
    await win(app).getByRole('button', { name: /^Branches/ }).click()
    await expect(win(app).getByRole('listbox').getByRole('group')).toHaveCount(1)

    // By a word only its text has, shown where.
    await field(app).fill('throughput')
    await expect(group(app, 'Notes').getByRole('option')).toContainText(['SQLite stays'])
    await expect(win(app).locator('mark').first()).toHaveText('throughput')
    await field(app).press('Enter')
    await expect(win(app)).toHaveCount(0)
    await expect(app.getByRole('dialog', { name: 'Decision' })).toContainText('We looked at Postgres')

    // By its key; people, mail; a setting by what it is about.
    await app.keyboard.press('ControlOrMeta+k')
    await field(app).fill('rel-7')
    await expect(win(app).getByRole('option').first()).toContainText('REL-7')
    await field(app).fill('Marisol')
    await expect(group(app, 'People').getByRole('option')).toContainText(['Marisol Keane'])
    await expect(group(app, 'Mail').getByRole('option', { name: /Moving your webhooks/ })).toBeVisible()
    await expect(group(app, 'Notes')).toContainText('Questions for Marisol')
    await shot(app, 'people')
    await field(app).fill('dark theme')
    await win(app).getByRole('option', { name: 'Settings: Appearance' }).click()
    await expect(app).toHaveURL(/settings=appearance$/)
  })
})

test('it is a window: arrows choose, Escape and ⌘K close it, minimized it keeps its words', async ({ app }) => {
  await app.getByRole('button', { name: 'Search and run commands' }).click()
  await field(app).fill('go to')
  const on = () => win(app).locator('[aria-selected="true"]').innerText()
  const first = await on()
  await field(app).press('ArrowDown')
  expect(await on()).not.toBe(first)
  await field(app).press('ArrowUp')
  expect(await on()).toBe(first)
  await field(app).press('Escape')
  await expect(win(app)).toHaveCount(0)
  await app.keyboard.press('ControlOrMeta+k')
  await field(app).fill('zebra')
  await win(app).getByRole('button', { name: /Minimize/ }).click()
  await app.keyboard.press('ControlOrMeta+k')
  await expect(field(app)).toBeFocused()
  await expect(field(app)).toHaveValue('zebra')
  await expect(win(app)).toContainText('Nothing found for “zebra”')
  await app.keyboard.press('ControlOrMeta+k')
  await expect(win(app)).toHaveCount(0)
})
