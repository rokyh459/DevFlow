import { test, expect } from './fixtures'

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
  await app.getByRole('button', { name: 'Milestone', exact: true }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Checkout works')
  await app.getByRole('dialog').getByRole('button', { name: 'Add milestone' }).click()
  await app.getByRole('button', { name: 'Open milestone Checkout works' }).click()
  const milestone = app.getByRole('complementary', { name: 'Milestone details' })
  await milestone.getByLabel(/Add a task/).fill('Card payments !high ~m')
  await app.keyboard.press('Enter')
  await milestone.getByRole('button', { name: 'Open Card payments' }).click()

  // The task: an acceptance item, a subtask and a note.
  const task = app.getByRole('complementary', { name: 'Task details' })
  await expect(task.getByText('SHO-1', { exact: true }).first()).toBeVisible()
  await task.getByLabel('Add an acceptance item').fill('A test card is charged')
  await app.keyboard.press('Enter')
  await expect(task.getByLabel('A test card is charged', { exact: true })).toBeVisible()
  await task.getByLabel(/Add a subtask/).fill('Pick a provider')
  await app.keyboard.press('Enter')
  await expect(task.getByRole('button', { name: 'Open Pick a provider' })).toBeVisible()
  await task.getByRole('button', { name: 'Write a note…' }).click()
  await task.getByLabel('Note', { exact: true }).fill('Stripe looks right')
  await task.getByRole('button', { name: 'Add note' }).click()
  await expect(task.getByText('Stripe looks right')).toBeVisible()

  // Connect a repo and take its open issue as a task.
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  github.addIssue('octo/shop', { title: 'Cart loses items' })
  await tabs.getByRole('link', { name: 'GitHub' }).click()
  await app.getByRole('button', { name: 'Connect a repo' }).click()
  await app.getByRole('combobox', { name: 'Repository' }).click()
  // The list has to open inside the dialog, or it ends up behind it.
  await app.getByRole('dialog', { name: /Connect Shop/ }).getByRole('option', { name: 'octo/shop' }).click()
  await app.getByRole('button', { name: 'Connect repo' }).click()
  const imports = app.getByRole('dialog', { name: 'Make tasks from open issues?' })
  await imports.getByRole('button', { name: 'Add 1 task' }).click()
  await expect(imports).toBeHidden()

  // A PR that names the task moves it, and merging finishes it.
  const pull = github.addPull('octo/shop', { title: 'SHO-1 Card payments', headRefName: 'sho-1-card-payments' })
  await app.getByRole('button', { name: 'Check GitHub now' }).click()
  await expect(app.getByRole('button', { name: /Open pull request/ })).toBeVisible()
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  await expect(app.getByRole('region', { name: 'In Review' }).or(app.locator('.section', { hasText: 'In Review' })).getByText('Card payments')).toBeVisible()

  await tabs.getByRole('link', { name: 'GitHub' }).click()
  await app.getByRole('button', { name: /Open pull request/ }).click()
  await app.getByRole('button', { name: 'Merge…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Merge', exact: true }).click()
  await expect(app.getByRole('dialog')).toBeHidden()
  expect(pull.state).toBe('MERGED')
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  await app.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(app.locator('.section', { hasText: 'Finished' }).getByText('Card payments')).toBeVisible()

  // Everything is in the backup repo, as files.
  await app.getByRole('link', { name: /Settings, signed in/ }).click()
  await app.getByRole('button', { name: 'Back up now' }).click()
  await expect.poll(() => Object.values(github.files('octo/devflow-backup')).some(f => f.includes('Stripe looks right'))).toBe(true)
  await expect.poll(() => Object.keys(github.files('octo/devflow-backup')).filter(p => p.startsWith('tasks/')).length).toBe(3)
})

test('a second browser restores everything from the backup', async ({ app, github, extensionId, context }) => {
  await app.getByRole('link', { name: 'Unsorted' }).click()
  await app.getByLabel(/Write down anything/).fill('Remember me')
  await app.keyboard.press('Enter')
  await expect(app.getByRole('button', { name: 'Open Remember me' })).toBeVisible()
  await app.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now' }))
  await expect.poll(() => Object.values(github.files('octo/devflow-backup')).some(f => f.includes('Remember me'))).toBe(true)

  const { launch, extensionIdOf, signIn } = await import('./fixtures')
  void extensionId; void context
  const other = await launch()
  try {
    const page = await other.newPage()
    await signIn(page, await extensionIdOf(other))
    await page.getByRole('link', { name: /Unsorted/ }).click()
    await expect(page.getByRole('button', { name: 'Open Remember me' })).toBeVisible({ timeout: 15_000 })
  } finally { await other.close() }
})

test('the device code sign-in', async ({ blank, extensionId }) => {
  await blank.goto(`chrome-extension://${extensionId}/index.html`)
  await blank.getByRole('button', { name: 'Sign in with GitHub' }).click()
  await blank.getByRole('heading', { level: 1, name: 'Home' }).waitFor({ timeout: 15_000 })
})

test('a designed doc is written, checked, shown and edited', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Docs')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  await app.getByRole('button', { name: 'New doc' }).click()
  await app.getByRole('button', { name: 'Create doc' }).click()
  const editor = app.locator('.doc-editor textarea')
  await expect(app.getByTestId('doc').locator('h1')).toBeVisible()
  const good = await editor.inputValue()
  await editor.fill(`${good}\n<script>alert(1)</script>`)
  await expect(app.getByText('Fix this before saving')).toBeVisible()
  await expect(app.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await editor.fill(good.replace(/(<df-summary>)[\s\S]*?(<\/df-summary>)/, '$1<p>We will write it down.</p>$2'))
  await app.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(app.getByRole('button', { name: 'Edit', exact: true })).toBeVisible()
  await expect(app.getByTestId('doc').getByText('We will write it down.')).toBeVisible()
})
