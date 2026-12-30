import { test, expect } from '../support/fixtures'

test('sign in, plan a project without a repo, connect one, and a merged PR finishes its task', async ({ app, github }) => {
  // Signing in made the private backup repo.
  expect(github.repo('octo/devflow-backup').private).toBe(true)

  // A project without a repo.
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByLabel('Goal').fill('People can buy things')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toContainText('Shop')

  // Its roadmap: a phase, a milestone with a finish line, a task in it.
  const tabs = app.getByRole('navigation', { name: 'Project' })
  await tabs.getByRole('link', { name: 'Roadmap' }).click()
  await app.getByRole('button', { name: 'Add the first phase' }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Build')
  await app.getByRole('dialog').getByRole('button', { name: 'Add phase' }).click()
  await expect(app.getByRole('dialog')).toHaveCount(0)
  await app.getByRole('textbox', { name: 'Add a milestone' }).fill('Checkout works')
  await app.keyboard.press('Enter')
  await app.getByRole('button', { name: 'Open milestone Checkout works' }).click()
  const milestone = app.getByRole('complementary', { name: 'Milestone details' })
  await milestone.getByLabel(/Add a task/).fill('Card payments !high ~m')
  await app.keyboard.press('Enter')
  await milestone.getByRole('button', { name: 'Open Card payments' }).click()

  // The task: an acceptance item, a subtask and a note.
  const task = app.getByRole('complementary', { name: 'Task details' })
  await expect(task.getByText('SHO-1', { exact: true }).first()).toBeVisible()
  await task.getByLabel('Add something that must be true').fill('A test card is charged')
  await app.keyboard.press('Enter')
  await expect(task.getByRole('checkbox', { name: 'A test card is charged' })).toBeVisible()
  await task.getByLabel(/Add a subtask/).fill('Pick a provider')
  await app.keyboard.press('Enter')
  await expect(task.getByRole('button', { name: 'Open Pick a provider' })).toBeVisible()
  await task.getByRole('button', { name: 'Write a note…' }).click()
  await task.getByLabel('Note', { exact: true }).fill('Stripe looks right')
  await task.getByRole('button', { name: 'Add note' }).click()
  await expect(task.getByText('Stripe looks right')).toBeVisible()
  await task.getByRole('button', { name: 'Close' }).click() // it lies over the page's buttons

  // Connect a repo and take its open issue as a task.
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  github.addIssue('octo/shop', { title: 'Cart loses items' })
  await tabs.getByRole('link', { name: 'Overview' }).click()
  await expect(app.locator('.standing')).toBeVisible()
  // On a phone what is in its header stays inside the card.
  await app.setViewportSize({ width: 390, height: 720 })
  await expect.poll(() => app.locator('.standing').evaluate(c => c.scrollWidth <= c.clientWidth)).toBe(true)
  await app.setViewportSize({ width: 1280, height: 720 })
  // The page's own menu opens the same window.
  await app.getByRole('button', { name: 'Project actions' }).click()
  await app.getByRole('menuitem', { name: 'Connect a repo…' }).click()
  const connect = app.getByRole('dialog', { name: /^Connect .+ to GitHub$/ })
  await expect(connect).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(connect).toBeHidden()
  await app.locator('.standing').getByRole('button', { name: 'Connect a repo' }).click()
  await app.getByRole('combobox', { name: 'Repository' }).click()
  // The list has to open above the window, or it can't be clicked.
  await app.getByRole('option', { name: 'octo/shop' }).click()
  await app.getByRole('button', { name: 'Connect repo' }).click()
  const imports = app.getByRole('dialog', { name: 'Make tasks from open issues?' })
  await imports.getByRole('button', { name: 'Add 1 task' }).click()
  await expect(imports).toBeHidden()
  await tabs.getByRole('link', { name: 'GitHub' }).click()

  // A PR that names the task moves it, and merging finishes it.
  const pull = github.addPull('octo/shop', { title: 'SHO-1 Card payments', headRefName: 'sho-1-card-payments' })
  await app.getByRole('button', { name: 'Check GitHub now' }).click()
  await expect(app.getByRole('button', { name: /Open pull request/ })).toBeVisible()
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  await expect(app.getByRole('region', { name: 'In Review' }).or(app.locator('#main .section', { hasText: 'In Review' })).getByText('Card payments')).toBeVisible()

  await tabs.getByRole('link', { name: 'GitHub' }).click()
  await app.getByRole('button', { name: /Open pull request/ }).click()
  await app.getByRole('button', { name: 'Merge…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(app.getByRole('dialog')).toBeHidden()
  expect(pull.state).toBe('MERGED')
  await app.locator('.win').getByRole('button', { name: 'Close', exact: true }).click()
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  await app.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(app.locator('.section', { hasText: 'Finished' }).getByText('Card payments')).toBeVisible()

  // Another repo takes the first one's place. Its issue has the number of one that is a task already, and is still offered.
  github.addRepo('octo/shop-next', { files: { 'README.md': '# Shop, again' } })
  github.addIssue('octo/shop-next', { title: 'Start over' })
  await tabs.getByRole('link', { name: 'Overview' }).click()
  await app.getByRole('button', { name: 'GitHub actions' }).click()
  await app.getByRole('menuitem', { name: 'Connect a different repo…' }).click()
  const change = app.getByRole('dialog', { name: 'Connect a different repo' })
  await change.getByRole('combobox', { name: 'Repository' }).click()
  await app.getByRole('option', { name: 'octo/shop-next' }).click()
  await change.getByRole('button', { name: 'Connect repo' }).click()
  await expect(imports).toContainText('Start over')
  await imports.getByRole('button', { name: 'Not now' }).click()
  await expect(app.locator('.repo-card')).toContainText('shop-next')

  // Everything is in the backup repo, as files.
  await app.getByRole('link', { name: /Settings, signed in/ }).click()
  await app.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Backup' }).click()
  await app.locator('#settings-backup').getByRole('button', { name: 'Sync now' }).click()
  await expect.poll(() => Object.values(github.files('octo/devflow-backup')).some(f => f.includes('Stripe looks right'))).toBe(true)
  await expect.poll(() => Object.keys(github.files('octo/devflow-backup')).filter(p => p.startsWith('tasks/')).length).toBe(3)
})

test('a second browser restores everything from the backup', async ({ app, github, extensionId, context }) => {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  await app.getByLabel(/Write down anything/).fill('Remember me')
  await app.keyboard.press('Enter')
  await expect(app.getByRole('button', { name: 'Open Remember me' })).toBeVisible()
  await app.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now' }))
  await expect.poll(() => Object.values(github.files('octo/devflow-backup')).some(f => f.includes('Remember me'))).toBe(true)

  const { launch, extensionIdOf, signIn } = await import('../support/fixtures')
  void extensionId; void context
  const other = await launch()
  try {
    const page = await other.newPage()
    await signIn(page, await extensionIdOf(other))
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
    await expect(page.getByRole('button', { name: 'Open Remember me' })).toBeVisible({ timeout: 15_000 })
  } finally { await other.close() }
})

test('switching a project tab keeps the header in place', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Tabs')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  const tabs = app.getByRole('navigation', { name: 'Project' })
  await tabs.evaluate(el => { (el as any).same = true })
  await tabs.getByRole('link', { name: 'Docs' }).click()
  await expect(app.getByLabel('Name of the new doc')).toBeVisible()
  await expect(tabs.getByRole('link', { name: 'Docs' })).toHaveAttribute('aria-current', 'page')
  expect(await tabs.evaluate(el => (el as any).same)).toBe(true)
})

test('the device code sign-in', async ({ blank, extensionId }) => {
  await blank.goto(`chrome-extension://${extensionId}/index.html`)
  await blank.getByRole('button', { name: 'Sign in with GitHub' }).click()
  await blank.getByRole('heading', { level: 1, name: 'Home' }).waitFor({ timeout: 15_000 })
})
