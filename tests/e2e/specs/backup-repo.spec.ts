import { expect, type Page } from '@playwright/test'
import { signIn, test } from '../support/fixtures'
import type { FakeGitHub } from '../../support/fakeGitHub'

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
  await expect(page.getByRole('heading', { level: 1, name: 'Back up Work' })).toBeVisible()
  const repo = page.getByRole('combobox', { name: 'Private GitHub repo' })
  await expect(repo).toContainText('devflow-backup-work')
  await repo.click()
  await page.getByRole('option', { name: /Shared with Personal/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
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
  await expect(page.getByRole('heading', { level: 1, name: 'Back up Side' })).toHaveCount(0)
  await backedUp(github, 'octo/devflow-backup-side')
})

/** Sign out in Settings, and in again as someone else. */
async function switchAccount(page: Page, github: FakeGitHub, login: string) {
  await page.evaluate(() => { location.hash = '#/settings/account' })
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.locator('.win:not(:has(.set-window))').getByRole('button', { name: 'Sign out' }).click()
  github.login = login
  await page.getByRole('button', { name: 'Use a token instead' }).click()
  await page.getByLabel('GitHub token').fill('ghp_other')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { level: 1, name: 'You’re signed in with another account' }).waitFor()
}

test('another account signs in: asked first, then the workspace moves there', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  await switchAccount(page, github, 'bob')
  await expect(page.getByText('backs up to octo/devflow-backup with @octo')).toBeVisible()
  if (process.env.OUT) for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 860 })
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.OUT}/account-${theme}-${width}.png` })
  }
  await page.getByRole('button', { name: /^Move Personal to @bob/ }).click()
  await expect(page.getByText('@bob · with a token you pasted')).toBeVisible()
  await backedUp(github, 'bob/devflow-backup')
})

test('another account signs in: it gets a workspace of its own', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  const before = github.files('octo/devflow-backup')
  await switchAccount(page, github, 'bob')
  await page.getByRole('button', { name: /^Open @bob as a separate workspace/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Back up bob' })).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await backedUp(github, 'bob/devflow-backup-bob')
  expect(github.files('octo/devflow-backup')).toEqual(before)
})

test('a backup repo that is gone can be left', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  await page.evaluate(() => { location.hash = '#/settings/backup' })
  await page.locator('#settings-backup').getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText(/Everything is already in sync|Synced:/)).toBeVisible()
  github.repos.delete('octo/devflow-backup')
  await page.locator('#settings-backup').getByRole('button', { name: 'Sync now' }).click()
  await expect(page.locator('.notice', { hasText: 'The last backup failed.' })).toContainText('@octo can’t see it')
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/failed.png` })
  await page.getByRole('button', { name: 'Change repo' }).click()
  await expect(page.locator('.win').getByLabel('Repo', { exact: true })).toHaveCount(0)
  await page.locator('.win:not(:has(.set-window))').getByRole('button', { name: 'Change repo' }).click()
  await expect(page.getByText('Change without a last backup?').first()).toBeVisible()
  if (process.env.OUT) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.OUT}/anyway.png` }) }
  await page.getByRole('button', { name: 'Change anyway' }).click()
  await expect(page.getByText('Personal now backs up to octo/devflow-backup')).toBeVisible()
  await backedUp(github, 'octo/devflow-backup')
})

/** What DevFlow keeps in a backup repo for a workspace, enough to find it by. The format is written out: importing it loads the database code before seed.ts has IndexedDB ready. */
const backupOf = (id: string, name: string) => ({ 'devflow.json': JSON.stringify({ app: 'devflow', format: 3, workspace: { id, name } }) })

test('signing in brings in the account’s other workspaces', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  github.addRepo('octo/devflow-backup', { files: backupOf('default', 'Personal') })
  github.addRepo('octo/devflow-backup-work', { files: backupOf('work12345678', 'Work') })
  await signIn(page, extensionId)
  await expect(page.getByText('Also brought in Work')).toBeVisible()
  await page.locator('.ws-switch').click()
  await page.getByRole('menuitemradio', { name: 'Work' }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect(page.locator('.ws-switch')).toContainText('Work')
})

test('a workspace of another GitHub account is connected, after signing in to it', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  github.addRepo('bob/devflow-backup', { files: backupOf('default', 'Personal') })
  github.addRepo('bob/devflow-backup-clients', { files: backupOf('clients12345', 'Clients') })
  github.login = 'bob'
  const shot = async (name: string) => {
    if (!process.env.OUT) return
    for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 860 })
      await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${process.env.OUT}/${name}-${theme}-${width}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 860 })
  }
  await page.locator('.ws-switch').click()
  await page.getByRole('menuitem', { name: 'New workspace…' }).click()
  await shot('new')
  await page.getByRole('button', { name: 'Connect existing' }).click()
  await shot('account')
  await page.getByRole('button', { name: /Another GitHub account/ }).click()
  await expect(page.getByText('ABCD-1234')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Clients' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Clients' }).uncheck()
  await shot('pick')
  await page.locator('.win').getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByText('Connected Personal (bob).')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Open Personal (bob)' }).click()
  await expect(page.locator('.ws-switch')).toContainText('Personal (bob)')
  await page.evaluate(() => { location.hash = '#/settings/account' })
  await expect(page.getByText('@bob · signed in with GitHub')).toBeVisible()
})

test('a new workspace is replaced by a backup; two with one name say where they are', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await signIn(page, extensionId)
  await backedUp(github, 'octo/devflow-backup')
  // The account's other workspaces come in by themselves once, after signing in: these are added when that is over.
  await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('devflow_bring_in')).devflow_bring_in ?? null)).toBeNull()
  github.addRepo('octo/devflow-backup-clients', { files: backupOf('clients12345', 'Clients') })
  github.addRepo('octo/devflow-backup-a', { files: backupOf('same11111111', 'Side') })
  github.addRepo('octo/devflow-backup-b', { files: backupOf('same22222222', 'Side') })
  await newWorkspace(page, 'Empty')
  const rows = page.locator('.signin-restore li')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Clients' })).not.toContainText('devflow-backup')
  await expect(page.getByRole('button', { name: 'Restore Side from devflow-backup-b' })).toBeVisible()
  if (process.env.SHOTS_DIR) for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 860 })
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/backup-${theme}-${width}.png` })
  }
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.getByRole('combobox', { name: 'Private GitHub repo' }).click()
  if (process.env.SHOTS_DIR) { await page.waitForTimeout(300); await page.screenshot({ path: `${process.env.SHOTS_DIR}/backup-open.png` }) }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Restore Clients' }).click()
  await expect(page.locator('.ws-switch')).toContainText('Clients', { timeout: 30_000 })
  await page.locator('.ws-switch').click()
  await expect(page.getByRole('menuitemradio', { name: 'Empty' })).toHaveCount(0)
})
