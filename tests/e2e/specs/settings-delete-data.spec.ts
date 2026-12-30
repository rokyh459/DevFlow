import { type Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const go = (app: Page, page: string) => app.evaluate(p => { location.hash = `#/${p}` }, page)

test('all data is deleted only after it is confirmed, and stays gone', async ({ app }) => {
  test.setTimeout(90_000)
  const workspace = () => app.evaluate(async () => (await chrome.storage.local.get('devflow_workspace')).devflow_workspace)
  const confirm = app.getByRole('dialog', { name: 'Delete all data?' }), ask = app.getByRole('button', { name: 'Delete…', exact: true })
  const before = await workspace()
  await go(app, 'settings/data')
  await ask.click()
  await expect(confirm).toContainText('There is no undo.')
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  expect(await workspace()).toBe(before)

  await ask.click()
  const reloaded = app.waitForEvent('load')
  await confirm.getByRole('button', { name: 'Delete all data' }).click()
  await reloaded
  // It starts like a new workspace: the old backup is there to restore, and nothing comes back by itself.
  await expect(app.getByRole('heading', { name: 'Back up Personal' })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Restore Personal' })).toBeVisible()
  await app.getByRole('button', { name: 'Continue' }).click()
  await expect(app.getByRole('navigation', { name: 'Main' })).toBeVisible()
  // The old one is gone, and the sign-in went to the workspace that is there now.
  const left = await app.evaluate(async () => {
    const all = await chrome.storage.local.get(null), auth = Object.entries(all).filter(([k]) => k.startsWith('devflow_auth')) as [string, { token?: string }][]
    return { workspaces: (all.devflow_workspaces as { id: string }[]).length, signIns: auth.length, signedIn: !!auth[0]?.[1].token, of: auth[0]?.[0].endsWith(all.devflow_workspace as string) }
  })
  expect(left).toEqual({ workspaces: 1, signIns: 1, signedIn: true, of: true })
})
