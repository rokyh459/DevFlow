import { expect, test } from '../support/fixtures'
import { enter, go, shot, start } from '../support/money'

test('all data is deleted only after it is confirmed, and stays gone', async ({ app }) => {
  await start(app, '100')
  await enter(app, [['20', 'Bus', 'Spent']])
  await go(app, 'settings/storage')
  const settings = app.locator('.set-window'), confirm = app.getByRole('dialog', { name: 'Delete all data?' })
  await settings.getByRole('button', { name: 'Delete…' }).click()
  await expect(confirm).toContainText('There is no undo.')
  await shot(app, 'delete-data')
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  await go(app, 'expenses')
  await expect(app.getByTestId('money-row')).toHaveCount(1)

  await go(app, 'settings/storage')
  await settings.getByRole('button', { name: 'Delete…' }).click()
  const reloaded = app.waitForEvent('load')
  await confirm.getByRole('button', { name: 'Delete all data' }).click()
  await reloaded
  // It starts like a new workspace: the old backup is there to restore, and nothing comes back by itself.
  await expect(app.getByRole('heading', { name: 'Back up Personal' })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Restore Personal' })).toBeVisible()
  await app.getByRole('button', { name: 'Continue' }).click()
  await expect(app.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await go(app, 'expenses')
  await expect(app.getByText('Start with what you have')).toBeVisible()
  await app.reload()
  await expect(app.getByText('Start with what you have')).toBeVisible()
  // The old database is gone, and the sign-in went to the workspace that is there now.
  const left = await app.evaluate(async () => {
    const all = await chrome.storage.local.get(null), auth = Object.entries(all).filter(([k]) => k.startsWith('devflow_auth')) as [string, { token?: string; sameAs?: string }][]
    return { workspaces: (all.devflow_workspaces as { id: string }[]).length, signIns: auth.length, signedIn: !!auth[0]?.[1].token, of: auth[0]?.[0].endsWith(all.devflow_workspace as string) }
  })
  expect(left).toEqual({ workspaces: 1, signIns: 1, signedIn: true, of: true })
})
