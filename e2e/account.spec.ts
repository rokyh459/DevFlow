import { expect, test } from './fixtures'

test('the GitHub account: status, profile, a gist, a repo’s settings and following', async ({ app, github }) => {
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const tabs = app.getByRole('navigation', { name: 'GitHub account' })
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'GitHub' }).click()

  await app.getByRole('button', { name: 'Set status' }).click()
  await app.getByLabel('What’s happening?').fill('Deep work')
  await app.locator('.win-form').getByRole('button', { name: 'Set status' }).click()
  await expect(app.locator('.acc-status')).toContainText('Deep work')

  await app.getByRole('button', { name: 'Edit profile' }).click()
  await app.getByLabel('Location').fill('Porto')
  await app.getByRole('button', { name: 'Save profile' }).click()
  await expect(app.locator('.acc-card')).toContainText('Porto')
  expect(github.me.profile).toEqual({ location: 'Porto' })

  await tabs.getByRole('link', { name: 'Gists' }).click()
  await app.getByRole('button', { name: 'New gist' }).first().click()
  await app.getByLabel('File name').fill('wait.ts')
  await app.getByLabel('Contents').fill('export const wait = 1')
  await app.getByRole('button', { name: 'Create secret gist' }).click()
  await app.getByRole('button', { name: 'Edit wait.ts' }).click()
  await app.getByLabel('Contents').fill('export const wait = 2')
  await app.getByRole('button', { name: 'Save gist' }).click()
  await expect.poll(() => github.me.gists[0].files['wait.ts'].content).toBe('export const wait = 2')

  await tabs.getByRole('link', { name: 'Repositories' }).click()
  await app.getByRole('button', { name: 'More for octo/shop' }).click()
  await app.getByRole('menuitem', { name: 'Settings…' }).click()
  await app.getByLabel('Description').fill('A small shop')
  await app.getByRole('button', { name: 'Save settings' }).click()
  await expect(app.locator('.acc-row', { hasText: 'shop' })).toContainText('A small shop')
  // Only what was changed is sent.
  expect(github.me.settings['octo/shop']).toEqual({ description: 'A small shop' })

  await tabs.getByRole('link', { name: 'People' }).click()
  await app.getByRole('button', { name: 'Follow back' }).click()
  await expect.poll(() => [...github.me.following]).toContain('marisol-k')
})
