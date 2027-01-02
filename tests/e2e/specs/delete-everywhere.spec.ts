import { expect, type Page } from '@playwright/test'
import { extensionIdOf, launch, signIn, test } from '../support/fixtures'

/* Two computers with the same workspace: what is deleted from all of them on one goes from the other too. */

const names = (page: Page) => page.evaluate(async () => ((await chrome.storage.local.get('devflow_workspaces')).devflow_workspaces as { id: string; name: string }[] | undefined ?? []).map(w => w.id))

test('deleting all data from all devices empties the other computer too', async ({ app: page, github }, info) => {
  test.setTimeout(150_000)
  const sent = () => { try { return Object.keys(github.files('octo/devflow-backup')) } catch { return [] } }
  await expect.poll(sent, { timeout: 30_000 }).toContain('devflow.json')

  const other = await launch()
  try {
    other.setDefaultTimeout(10_000)
    const there = await other.newPage()
    await signIn(there, await extensionIdOf(other))

    await page.evaluate(() => { location.hash = '#/settings/storage' })
    await page.locator('.set-window').getByRole('button', { name: 'Delete…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete all data?' })
    await expect(dialog.getByRole('radio', { name: /This computer/ })).toBeChecked()
    await dialog.getByText('All my devices').click()
    await page.screenshot({ path: info.outputPath('dialog.png') })
    await dialog.getByRole('button', { name: 'Delete all data' }).click()

    await expect.poll(sent, { timeout: 30_000 }).toEqual(expect.arrayContaining(['README.md', 'devflow.json']))
    await expect.poll(() => sent().length).toBe(2)
    const next = JSON.parse(github.files('octo/devflow-backup')['devflow.json']).deleted.next
    await expect.poll(() => names(page).catch(() => [])).toEqual([next])

    await there.evaluate(() => { location.hash = '#/settings/backup' })
    await there.locator('.set-window').getByRole('button', { name: /^(Back up|Sync)( now)?$/ }).first().click()
    await expect.poll(() => names(there).catch(() => []), { timeout: 30_000 }).toEqual([next])
    // Its open page goes on in the empty one, and sends nothing back to the old repo.
    await there.waitForTimeout(3000)
    await there.screenshot({ path: info.outputPath('other.png') })
    expect(sent().length).toBe(2)
  } finally { await other.close() }
})

test('a workspace deleted from all devices leaves a marked, empty backup', async ({ app: page, github }) => {
  test.setTimeout(120_000)
  await page.locator('.ws-switch').click()
  await page.getByRole('menuitem', { name: 'New workspace…' }).click()
  await page.getByLabel('Name').fill('Work')
  await page.getByRole('button', { name: 'Create and open' }).click()
  await page.getByRole('button', { name: 'Use a token instead' }).click()
  await page.getByLabel('GitHub token').fill('ghp_fake')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { level: 1, name: 'Back up Work' }).waitFor()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  const files = () => { try { return github.files('octo/devflow-backup-work') } catch { return {} as Record<string, string> } }
  await expect.poll(() => Object.keys(files()), { timeout: 30_000 }).toContain('devflow.json')
  const personal = github.files('octo/devflow-backup')

  await page.evaluate(() => { location.hash = '#/settings/workspace' })
  await page.locator('.set-window').getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete Work?' })
  await dialog.getByText('All my devices').click()
  await dialog.getByRole('button', { name: 'Delete workspace' }).click()
  await expect.poll(() => names(page).catch(() => [])).toEqual(['default'])
  expect(Object.keys(files()).sort()).toEqual(['README.md', 'devflow.json'])
  expect(JSON.parse(files()['devflow.json']).deleted.next).toBeUndefined()
  expect(github.files('octo/devflow-backup')).toEqual(personal)
})
