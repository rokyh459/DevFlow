import { expect, type Page } from '@playwright/test'
import { signIn, test } from './fixtures'
import type { FakeGitHub } from '../tests/fakeGitHub'

/* A new workspace and the account's backup repos: share one on a branch of its own, or get a new one; change it later. */

const backedUp = (github: FakeGitHub, repo: string, branch = 'main') =>
  expect.poll(() => { try { return github.files(repo, branch)['devflow.json'] ?? null } catch { return null } }, { timeout: 30_000 }).not.toBeNull()

/** A second workspace, from the switcher, up to its sign-in screen; signed in with a token. */
async function newWorkspace(page: Page, name: string) {
  await page.locator('.ws-switch').click()
  await page.getByRole('menuitem', { name: 'New workspace…' }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByRole('button', { name: 'Create and open' }).click()
  await page.getByRole('button', { name: 'Use a token instead' }).click()
  await page.getByLabel('GitHub token').fill('ghp_fake')
  await page.getByRole('button', { name: 'Continue' }).click()
}

test('a new workspace shares the backup repo on its own branch, and can move to a repo of its own', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  const personal = github.files('octo/devflow-backup')

  await newWorkspace(page, 'Work')
  await expect(page.getByRole('heading', { level: 1, name: 'Where should Work back up?' })).toBeVisible()
  await page.getByRole('button', { name: /^Use octo\/devflow-backup/ }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await backedUp(github, 'octo/devflow-backup', 'workspace/work')
  expect(JSON.parse(github.files('octo/devflow-backup', 'workspace/work')['devflow.json']).workspace.name).toBe('Work')
  // Personal's backup is as it was.
  expect(github.files('octo/devflow-backup')).toEqual(personal)

  await page.evaluate(() => { location.hash = '#/settings/backup' })
  await expect(page.getByText('On its own branch, workspace/work.')).toBeVisible()
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await page.getByRole('combobox', { name: 'Back up to' }).click()
  await page.getByRole('option', { name: /A new private repo/ }).click()
  await page.getByRole('button', { name: 'Change repo' }).click()
  await expect(page.getByText('Work now backs up to octo/devflow-backup-work.')).toBeVisible()
  await backedUp(github, 'octo/devflow-backup-work')
  expect(github.files('octo/devflow-backup')).toEqual(personal)
})

test('a new workspace on an account with no backup repo gets one without being asked', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  // As if this workspace's account were another one, with no DevFlow repo.
  github.repo('octo/devflow-backup')!.private = false
  await newWorkspace(page, 'Side')
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect(page.getByRole('heading', { level: 1, name: 'Where should Side back up?' })).toHaveCount(0)
  await backedUp(github, 'octo/devflow-backup-side')
})
