import { expect, test } from '../support/fixtures'

test('the GitHub account: status, profile, a gist, a repo’s settings and following', async ({ app, github }) => {
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  // Each part of the account is a page in the sidebar's GitHub group.
  const pages = app.locator('[data-section="github"]')
  await pages.getByRole('link', { name: 'Profile' }).click()

  await app.getByRole('button', { name: 'Set status' }).click()
  await app.getByLabel('What’s happening?').fill('Deep work')
  await app.locator('.win-form').getByRole('button', { name: 'Set status' }).click()
  await expect(app.locator('.acc-status')).toContainText('Deep work')

  await app.getByRole('button', { name: 'Edit profile' }).click()
  await app.getByLabel('Location').fill('Porto')
  await app.getByRole('button', { name: 'Save profile' }).click()
  await expect(app.locator('.acc-card')).toContainText('Porto')
  expect(github.me.profile).toEqual({ location: 'Porto' })

  await pages.getByRole('link', { name: 'Gists' }).click()
  await app.getByRole('button', { name: 'New gist' }).first().click()
  await app.getByLabel('File name').fill('wait.ts')
  await app.getByLabel('Contents').fill('export const wait = 1')
  await app.getByRole('button', { name: 'Create secret gist' }).click()
  await app.getByRole('button', { name: 'Edit wait.ts' }).click()
  // The window before it may still be closing.
  await app.getByRole('dialog', { name: 'Edit gist' }).getByLabel('Contents').fill('export const wait = 2')
  await app.getByRole('button', { name: 'Save gist' }).click()
  await expect.poll(() => github.me.gists[0].files['wait.ts'].content).toBe('export const wait = 2')

  await pages.getByRole('link', { name: 'Repositories' }).click()
  await app.getByRole('button', { name: 'More for octo/shop' }).click()
  await app.getByRole('menuitem', { name: 'Settings…' }).click()
  await app.getByLabel('Description').fill('A small shop')
  await app.getByRole('button', { name: 'Save settings' }).click()
  await expect(app.locator('.acc-row', { hasText: 'shop' })).toContainText('A small shop')
  // Only what was changed is sent.
  expect(github.me.settings['octo/shop']).toEqual({ description: 'A small shop' })

  await pages.getByRole('link', { name: 'People' }).click()
  await app.getByRole('button', { name: 'Follow back' }).click()
  await expect.poll(() => [...github.me.following]).toContain('marisol-k')
})

test('invitations wait on the Organizations page, and a repo’s is answered there', async ({ app, github }) => {
  const invite = (id: number, full_name: string, description: string) => ({ id, repository: { full_name, description, private: true, owner: {} }, inviter: { login: 'ana' }, permissions: 'write', created_at: new Date(Date.now() - id * 36e5).toISOString(), expired: false })
  Object.assign(github.me, { orgs: [{ login: 'octo-tools', description: 'Small tools' }], orgInvites: [{ state: 'pending', role: 'member', organization: { login: 'relay-labs', description: 'Webhooks that arrive' } }], repoInvites: [invite(1, 'web-company/shop', 'The shop'), invite(2, 'ana/site', '')] })
  await app.evaluate(() => { location.hash = '#/github/organizations' })
  const rows = app.locator('.section', { hasText: 'Invitations' }).locator('.acc-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'relay-labs' }).getByRole('button', { name: 'Answer on GitHub' })).toBeVisible()
  await app.waitForTimeout(500)
  if (process.env.OUT) for (const [n, width] of [['wide', 1200], ['narrow', 420]] as const) { await app.setViewportSize({ width, height: 700 }); await app.waitForTimeout(300); await app.screenshot({ path: `${process.env.OUT}/invites-${n}.png` }) }
  await rows.filter({ hasText: 'web-company/shop' }).getByRole('button', { name: 'Accept' }).click()
  await expect(rows).toHaveCount(2)
  await expect(app.locator('.acc-row', { hasText: 'web-company' })).toContainText('Repos only')
  await rows.filter({ hasText: 'ana/site' }).getByRole('button', { name: 'Decline' }).click()
  await app.locator('.win-form, .modal, .win').getByRole('button', { name: 'Decline' }).click()
  await expect(rows).toHaveCount(1)
  expect(github.me.repoInvites).toEqual([])
})
