import { seed } from './seed'
import { settled, signIn, test, expect } from './fixtures'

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

  const { launch, extensionIdOf, signIn } = await import('./fixtures')
  void extensionId; void context
  const other = await launch()
  try {
    const page = await other.newPage()
    await signIn(page, await extensionIdOf(other))
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
    await expect(page.getByRole('button', { name: 'Open Remember me' })).toBeVisible({ timeout: 15_000 })
  } finally { await other.close() }
})

test('details sit beside the page, resize, stay while the page is used, minimize, and keep a draft', async ({ app }) => {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  await expect(app.locator('.main .skel')).toHaveCount(0) // a skeleton takes no input
  await app.getByLabel(/Write down anything/).fill('Sort the photos !high')
  await app.getByRole('combobox', { name: 'Size' }).click()
  await app.getByRole('option', { name: 'S', exact: true }).click()
  await app.getByRole('button', { name: 'Add', exact: true }).click()
  const row = app.getByTestId('task-row')
  await expect(row).toContainText('High')

  await app.getByRole('button', { name: 'Open Sort the photos' }).click()
  const sheet = app.getByRole('complementary', { name: 'Task details' })
  await expect(sheet).toBeVisible()
  // Its edge can be taken hold of once it has slid in.
  await expect.poll(() => app.locator('.win').evaluate(el => el.getAnimations().length)).toBe(0)

  const edge = app.getByRole('separator', { name: 'Resize the panel' })
  const width = async () => Number(await edge.getAttribute('aria-valuenow'))
  const was = await width()
  const box = (await edge.boundingBox())!
  await app.mouse.move(box.x + 6, box.y + 100)
  await app.mouse.down()
  await app.mouse.move(box.x - 94, box.y + 100, { steps: 5 })
  await app.mouse.up()
  expect(Math.abs((await width()) - was - 100)).toBeLessThan(8)
  await app.reload()
  await expect.poll(width).toBeGreaterThan(was + 90)

  // The page next to it can be used meanwhile.
  await app.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(app.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(sheet).toBeVisible()

  // Minimized, it leaves the address and waits in the dock with what was typed.
  const subtask = sheet.getByLabel(/Add a subtask/)
  await subtask.fill('Half typed')
  await app.getByRole('button', { name: 'Minimize' }).click()
  await expect(sheet).toBeHidden()
  await expect.poll(() => app.url()).not.toContain('task=')
  await app.getByRole('navigation', { name: 'Minimized windows' }).getByRole('button', { name: /^Sort the photos/ }).click()
  await expect(subtask).toHaveValue('Half typed')
  await expect.poll(() => app.url()).toContain('task=')

  // Pulled by its title bar, even where the bar holds the task's key, it becomes a floating window that can be moved.
  await settled(app)
  const bar = (await app.locator('.win-slot').boundingBox())!
  await app.mouse.move(bar.x + 5, bar.y + bar.height / 2)
  await app.mouse.down()
  await app.mouse.move(bar.x - 195, bar.y + 60, { steps: 6 })
  await app.mouse.up()
  const floating = app.getByRole('dialog', { name: 'Task details' })
  await expect(floating.getByLabel(/Add a subtask/)).toHaveValue('Half typed')
  await app.getByRole('button', { name: 'Put at the side' }).click()
  await expect(sheet).toBeVisible()

  await subtask.fill('')
  await app.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => app.url()).not.toContain('task=')
  // Back shows it again.
  await app.goBack()
  await expect(sheet).toBeVisible()
})

test('Everything folds, and keeps docs and notes that belong to no project', async ({ app }) => {
  const nav = app.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Notes' }).click()
  // Not the stand-in's field while the notes load: it is inert, which `fill` doesn't look at.
  await app.locator('[aria-label="Note"]:not([inert] *)').fill('Renew the passport')
  await app.getByRole('button', { name: 'Add note' }).click()
  await expect(app.locator('.note')).toContainText('Renew the passport')

  await nav.getByRole('link', { name: 'Docs' }).click()
  await app.getByLabel('Name of the new doc').fill('House rules')
  await app.getByRole('button', { name: 'Create doc' }).click()
  await expect(app).toHaveURL(/#\/inbox\/docs\/.+edit=1/)

  // Folded, only the open page stays in sight; it's remembered.
  const menu = nav.getByRole('button', { name: 'Everything', exact: true })
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('link', { name: 'Notes' })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Docs' })).toBeVisible()
  await app.reload()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
})

test('a due date and time come from the calendar, by mouse or keyboard', async ({ app }) => {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  const due = app.locator('.add-task').getByRole('button', { name: /^Due date/ })
  await due.click()
  const calendar = app.getByRole('dialog', { name: 'Due date' })
  await calendar.getByRole('button', { name: 'Tomorrow' }).click()
  // It stays open for a time; Enter in the time keeps it and closes.
  await expect(due).toContainText('Tomorrow')
  // A time is typed the way people say it, or turned to on the wheels under the box; Enter closes the panel.
  const time = calendar.getByRole('combobox', { name: 'Time' })
  await time.fill('2:30pm')
  await expect(app.getByRole('spinbutton', { name: 'Hour' })).toHaveAttribute('aria-valuetext', /^(02|14)$/)
  await expect(app.getByRole('spinbutton', { name: 'Minute' })).toHaveAttribute('aria-valuetext', '30')
  await time.press('Enter')
  await expect(calendar).toHaveCount(0)
  await expect(due).toContainText(/Tomorrow (2:30|14:30)/)
  await due.click()
  await time.click()
  // A value typed on a wheel moves on to the next one: 9, 00, then AM where there is such a wheel.
  await time.press('ArrowDown')
  await app.keyboard.type('900a')
  await app.keyboard.press('Enter')
  await expect(calendar).toHaveCount(0)
  await expect(due).toContainText(/Tomorrow (9:00|09:00)/)
  await due.click()
  await calendar.getByRole('button', { name: 'Remove time' }).click()
  await expect(due).toHaveText('Tomorrow')
  await app.keyboard.press('Escape')

  // Opens on the chosen day; a week on is one arrow down.
  await due.press('Enter')
  const before = await app.locator('.cal-day:focus').getAttribute('data-date')
  await app.keyboard.press('ArrowDown')
  const after = await app.locator('.cal-day:focus').getAttribute('data-date')
  expect((Date.parse(after!) - Date.parse(before!)) / 864e5).toBe(7)
  await app.keyboard.press('Enter')
  await expect(due).not.toContainText('Tomorrow')
  await app.keyboard.press('Escape')
  await expect(due).toBeFocused()
  await due.click()
  const month = calendar.locator('.cal-title')
  const shown = await month.innerText()
  await calendar.getByRole('grid').hover()
  await app.mouse.wheel(0, 100)
  await expect(month).not.toHaveText(shown)
  await app.waitForTimeout(250)
  await app.mouse.wheel(0, -100)
  await expect(month).toHaveText(shown)
  // With no room under or over the control, all of it still shows.
  await app.setViewportSize({ width: 1280, height: 460 })
  await expect(calendar.locator('.cal-day').last()).toBeInViewport({ ratio: 1 })
  await calendar.getByRole('button', { name: 'Remove date' }).click()
  await expect(due).toHaveText('Due')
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

test('a Markdown doc is written in place and kept as Markdown', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Docs')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /Docs/ }).click()
  await app.getByRole('button', { name: 'Create doc' }).click()
  const text = app.locator('.ProseMirror')
  // A plan keeps its sections: written under the first one.
  await text.getByRole('heading', { name: 'Goal' }).click()
  await app.keyboard.press('End'); await app.keyboard.press('Enter')
  await app.keyboard.type('We will write it down.')
  const body = () => app.evaluate(() => new Promise<string>(ok => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result[0].body) } }
  }))
  await expect.poll(body).toContain('## Goal\n\nWe will write it down.')
  await app.reload()
  await expect(app.locator('.ProseMirror')).toContainText('We will write it down.')
})

test('a dialog that exists only while open animates out, and opens fresh the next time', async ({ app }) => {
  // With no projects, the sidebar has one way to make one, not two.
  const sidebar = app.getByRole('navigation', { name: 'Main' })
  await expect(sidebar.getByRole('button', { name: 'New project' })).toHaveCount(1)
  await sidebar.getByRole('button', { name: 'New project' }).click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByLabel('Name').fill('Half typed')
  // The key's small print is behind an info icon: hovering or pressing it shows it.
  const info = dialog.locator('.field', { hasText: 'Key' }).last().getByRole('button', { name: 'More info' })
  await info.click()
  await expect(app.locator('.tooltip')).toContainText('Tasks become HT-1')
  // Record what happens to the <dialog> from the click on: it has to be seen leaving before it's gone.
  const opacities = app.evaluate(() => new Promise<number[]>(ok => {
    const el = document.querySelector('.win')!
    const seen: number[] = []
    const frame = () => {
      if (!el.isConnected) return ok(seen)
      if ((el as HTMLElement).inert) seen.push(Number(getComputedStyle(el).opacity))
      requestAnimationFrame(frame)
    }
    frame()
  }))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect((await opacities).some(o => o > 0 && o < 1)).toBe(true)
  await expect(app.getByRole('dialog')).toHaveCount(0)

  await sidebar.getByRole('button', { name: 'New project' }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('')
})

test('a dialog that is closing takes nothing more: a second Enter doesn’t add it twice', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Roadmap' }).click()
  await app.getByRole('button', { name: 'Add the first phase' }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Build')
  await app.keyboard.press('Enter')
  await app.keyboard.type('x')
  await app.keyboard.press('Enter')
  await expect(app.getByRole('dialog')).toHaveCount(0)
  await expect(app.getByRole('textbox', { name: 'Add a milestone' })).toHaveCount(1)
})

test('a web-page doc runs its own scripts in the sandbox, apart from DevFlow', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Pages')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /Docs/ }).click()
  await app.getByLabel('Name of the new doc').fill('Live chart')
  await app.getByRole('combobox', { name: 'Format' }).click()
  await app.getByRole('option', { name: /Web page/ }).click()
  await expect(app.getByRole('button', { name: /^Template:/ })).toHaveCount(0)
  await app.getByRole('button', { name: 'Create doc' }).click()
  await app.locator('textarea.code-edit').fill('<!DOCTYPE html><h1 id="t">Waiting</h1><script>document.getElementById("t").textContent = typeof chrome !== "undefined" && chrome.storage ? "Has extension APIs" : "Ran, sandboxed"</script>')
  const preview = app.frameLocator('.doc-preview iframe').frameLocator('iframe')
  await expect(preview.locator('h1')).toHaveText('Ran, sandboxed')
  await app.getByRole('button', { name: 'Save' }).click()
  await expect(app.frameLocator('[data-testid="page-doc"]').frameLocator('iframe').locator('h1')).toHaveText('Ran, sandboxed')
})

test('note kinds are the same in the filter, the add card and the menu', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await app.getByRole('textbox', { name: 'Note', exact: true }).fill('We ship on Friday')
  await app.getByRole('combobox', { name: 'Kind of note' }).click()
  const kinds = ['Note', 'Decision', 'Progress']
  await expect(app.getByRole('option')).toHaveText(kinds)
  await app.getByRole('option', { name: 'Decision' }).click()
  await app.keyboard.press('ControlOrMeta+Enter')
  await app.getByRole('combobox', { name: 'Filter by Kind' }).click()
  await expect(app.getByRole('option')).toHaveText([/^Note/, /^Decision/, /^Progress/])
  await app.keyboard.press('Escape')
  await app.getByRole('button', { name: 'Note actions' }).first().click()
  await expect(app.getByRole('menuitemradio')).toHaveText(kinds)
  await expect(app.getByRole('menuitemradio', { name: 'Decision' })).toHaveAttribute('aria-checked', 'true')
})

test('a note shows a preview, and opens in full beside its details', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await app.getByRole('textbox', { name: 'Note', exact: true }).fill(`Moving day\n\n${'Pack the books first. '.repeat(80)}\n\nThe last line`)
  await app.keyboard.press('ControlOrMeta+Enter')
  const card = app.locator('.note')
  await expect(card).not.toContainText('The last line')
  await card.getByRole('button', { name: 'Open Moving day' }).click()
  const dialog = app.getByRole('dialog')
  await expect(dialog.getByText('The last line')).toBeVisible()
  await expect(dialog.getByRole('complementary', { name: 'Details' })).toContainText('Written by')
  // Open to write in: a title typed is kept, closing the window right away included.
  await dialog.getByRole('textbox', { name: 'Title' }).fill('The move')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect(card.getByRole('heading')).toHaveText('The move')
})

test('handoffs have their own tab, and stay out of the notes', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  const tabs = app.getByRole('navigation', { name: 'Project' })
  await tabs.getByRole('link', { name: 'Handoff' }).click()
  await app.getByRole('button', { name: 'Write a handoff' }).click()
  const form = app.getByRole('dialog', { name: 'Write a handoff' })
  await form.getByLabel('Next').fill('Handle declined cards')
  await form.getByLabel('Already done').fill('Charging works in test mode')
  await form.getByRole('button', { name: 'Hand off' }).click()
  await expect(form).toBeHidden()
  await expect(app.locator('.handoff')).toContainText('The whole project')
  await expect(app.locator('.handoff-next')).toContainText('Handle declined cards')
  // Closed again the moment it shows, before what is in it has loaded (only the first time does it still have to).
  await app.evaluate(() => new Promise<void>(done => {
    new MutationObserver((_, seen) => {
      if (!document.querySelector('[data-window]')) return
      seen.disconnect(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); setTimeout(done, 1000)
    }).observe(document.body, { childList: true, subtree: true })
    document.querySelector<HTMLElement>('[aria-label="Open the handoff about The whole project"]')!.click()
  }))
  await expect(app).not.toHaveURL(/note=/)
  // The card opens the whole handoff.
  await app.getByRole('button', { name: 'Open the handoff about The whole project' }).click()
  await expect(app).toHaveURL(/note=/)
  await expect(app.getByRole('dialog', { name: 'Handoff' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(app).not.toHaveURL(/note=/)
  await app.getByRole('button', { name: 'Mark as done' }).click()
  await expect(app.getByText('No handoffs here')).toBeVisible()
  await app.getByRole('button', { name: 'Show all handoffs' }).click()
  await app.getByRole('button', { name: 'Handoff actions' }).click()
  await app.getByRole('menuitem', { name: 'Open it again' }).click()
  await expect(app.locator('.handoff-next')).toBeVisible()
  await tabs.getByRole('link', { name: 'Notes' }).click()
  await expect(app.getByText('No notes yet')).toBeVisible()
})

test('the Tasks page has every task, and can show only those in a project or in none', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Tasks' }).click()
  await app.getByLabel(/^Add a task/).fill('Card payments')
  await app.keyboard.press('Enter')
  await expect(app.getByTestId('task-row')).toHaveCount(1)
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  await app.getByLabel(/^Write down anything/).fill('Renew the passport')
  await app.keyboard.press('Enter')
  const rows = app.getByTestId('task-row'), show = app.getByRole('group', { name: 'Show' })
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Card payments' })).toContainText('Shop')
  await show.getByRole('button', { name: 'In a project' }).click()
  await expect(rows).toHaveText([/Card payments/])
  await show.getByRole('button', { name: 'No project' }).click()
  await expect(rows).toHaveText([/Renew the passport/])
})

test('a task can be added straight into a milestone from the Tasks tab', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  const tabs = app.getByRole('navigation', { name: 'Project' })
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  await expect(app.getByLabel(/^Add a task/)).toBeVisible()
  await expect(app.getByRole('combobox', { name: 'Milestone', exact: true })).toHaveCount(0)
  await tabs.getByRole('link', { name: 'Roadmap' }).click()
  await app.getByRole('button', { name: 'Add the first phase' }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Build')
  await app.getByRole('dialog').getByRole('button', { name: 'Add phase' }).click()
  await expect(app.getByRole('dialog')).toHaveCount(0)
  await app.getByRole('textbox', { name: 'Add a milestone' }).fill('Checkout works')
  await app.keyboard.press('Enter')
  await tabs.getByRole('link', { name: 'Tasks' }).click()
  const picker = app.getByRole('combobox', { name: 'Milestone', exact: true })
  await picker.click()
  await app.getByRole('option', { name: 'Checkout works' }).click()
  await expect(picker).toContainText('Checkout works')
  await app.screenshot({ path: process.env.SHOT ?? test.info().outputPath('add-milestone.png') })
  await app.getByLabel(/^Add a task/).fill('Card payments')
  await app.keyboard.press('Enter')
  await expect(app.getByTestId('task-row').getByRole('button', { name: 'Checkout works' })).toBeVisible()
  await expect(picker).not.toContainText('Checkout works')
})

test('a task’s phase can be chosen: when it is added, in the New task form, and later', async ({ blank: app, github, extensionId }) => {
  await seed(github)
  await signIn(app, extensionId)
  await app.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/phase-${name}.png` }) }
  const line = app.locator('.add-task'), phase = line.getByRole('combobox', { name: 'Phase', exact: true }), milestone = line.getByRole('combobox', { name: 'Milestone', exact: true })
  // Choosing a phase chooses its project, and the first milestone in it that isn't completed.
  await phase.click()
  await app.getByRole('option', { name: 'Reliable' }).click()
  await expect(line.getByRole('combobox', { name: 'Project', exact: true })).toContainText('Relay')
  await expect(milestone).toContainText('Retries')
  await shot('add')
  await app.getByLabel(/^Write down anything/).fill('Measure the queue')
  await app.keyboard.press('Enter')

  await app.getByRole('button', { name: 'Open Measure the queue' }).click()
  const detail = app.getByRole('complementary', { name: 'Task details' }), own = detail.getByRole('combobox', { name: 'Phase', exact: true }), its = detail.getByRole('combobox', { name: 'Milestone', exact: true })
  await expect(own).toContainText('Reliable')
  await expect(its).toContainText('Retries')
  // A milestone of another phase brings its phase; the same phase again leaves the milestone alone.
  await its.click()
  await expect(app.getByRole('listbox', { name: 'Milestone' }).locator('.dropdown-group')).toContainText(['Foundations', 'Reliable', 'Open to others'])
  await app.getByRole('option', { name: 'First outside user' }).click()
  await expect(own).toContainText('Open to others')
  await own.click()
  await app.getByRole('option', { name: 'Reliable' }).click()
  await expect(its).toContainText('Retries')
  await shot('detail')
  await own.click()
  await app.getByRole('option', { name: 'None' }).click()
  await expect(its).toContainText('None')
  await detail.getByRole('button', { name: 'Close' }).click()

  await app.goto(`chrome-extension://${extensionId}/index.html#/home`)
  await app.getByRole('button', { name: 'New task' }).first().click()
  const form = app.getByRole('dialog', { name: 'New task' })
  await expect(form.getByRole('combobox', { name: 'Phase' })).toHaveCount(0)
  await form.getByLabel('Title').fill('Write to the first users')
  await form.getByRole('combobox', { name: 'Project' }).click()
  await app.getByRole('option', { name: 'Relay' }).click()
  await form.getByRole('combobox', { name: 'Phase' }).click()
  await app.getByRole('option', { name: 'Open to others' }).click()
  await expect(form.getByRole('combobox', { name: 'Milestone' })).toContainText('Install in five minutes')
  await shot('form')
  await form.getByRole('button', { name: 'Add task' }).click()
  await expect(form).toHaveCount(0)
  await app.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  await app.getByRole('button', { name: 'Open Write to the first users' }).click()
  await expect(own).toContainText('Open to others')
})

test('the Tasks page adds a task into a milestone, chosen under its project', async ({ app }) => {
  for (const [name, milestone] of [['Shop', 'Checkout works'], ['Blog', 'First post is live']]) {
    await app.getByRole('link', { name: 'Projects' }).click()
    await app.getByRole('button', { name: 'New project' }).first().click()
    const dialog = app.getByRole('dialog', { name: 'New project' })
    await dialog.getByRole('radio', { name: /No repo yet/ }).check()
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await expect(dialog).toBeHidden()
    await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Roadmap' }).click()
    await app.getByRole('button', { name: 'Add the first phase' }).click()
    await app.getByRole('dialog').getByLabel('Name').fill('Build')
    await app.getByRole('dialog').getByRole('button', { name: 'Add phase' }).click()
    await expect(app.getByRole('dialog')).toHaveCount(0)
    await app.getByRole('textbox', { name: 'Add a milestone' }).fill(milestone)
    await app.keyboard.press('Enter')
    await expect(app.getByRole('button', { name: `Open milestone ${milestone}` })).toBeVisible()
  }
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  const milestone = app.getByRole('combobox', { name: 'Milestone', exact: true }), project = app.getByRole('combobox', { name: 'Project', exact: true })
  await milestone.click()
  const list = app.getByRole('listbox', { name: 'Milestone' })
  await expect(list.locator('.dropdown-group')).toHaveText(['Shop', 'Blog'])
  await expect(list.locator('.dropdown-label')).toHaveText(['None', 'Checkout works', 'First post is live'])
  // Choosing one chooses its project; another project lets go of it and offers its own.
  await list.getByRole('option', { name: 'First post is live' }).click()
  await expect(project).toContainText('Blog')
  await project.click()
  await app.getByRole('option', { name: 'Shop' }).click()
  await expect(milestone).not.toContainText('First post is live')
  await milestone.click()
  await expect(list.locator('.dropdown-label')).toHaveText(['None', 'Checkout works'])
  await list.getByRole('option', { name: 'Checkout works' }).click()
  await app.getByLabel(/^Write down anything/).fill('Card payments')
  await app.keyboard.press('Enter')
  const row = app.getByTestId('task-row')
  await expect(row).toContainText('Shop')
  await row.getByRole('button', { name: 'Open Card payments' }).click()
  await expect(app.getByRole('combobox', { name: 'Milestone', exact: true }).filter({ hasText: 'Checkout works' })).toBeVisible()
})

test('a folder needs a name of its own, and its button has no focus ring after a click', async ({ app }) => {
  await app.getByRole('link', { name: 'Projects' }).click()
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Shop')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  const button = app.getByRole('button', { name: 'New folder' }), form = app.getByRole('dialog', { name: 'New folder' })
  const outline = () => button.evaluate(el => getComputedStyle(el).outlineStyle)
  await button.click()
  await form.getByLabel('Name').pressSequentially('Design')
  await form.getByRole('button', { name: 'Create folder' }).click()
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  expect(await outline()).toBe('none')
  // The same name again is refused in the form, which stays open.
  await button.click()
  await form.getByLabel('Name').pressSequentially('design')
  await app.keyboard.press('Enter')
  await expect(form.getByRole('alert')).toHaveText('There is already a folder called “Design” here.')
  await expect(app.getByRole('list', { name: 'Folders' }).getByRole('listitem')).toHaveCount(1)
  await form.getByRole('button', { name: 'Cancel' }).click()
  // With the keyboard, the ring is there again.
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  await app.keyboard.press('Enter')
  await form.getByLabel('Name').pressSequentially('Research')
  await app.keyboard.press('Enter')
  await expect(form).toBeHidden()
  await expect(button).toBeFocused()
  expect(await outline()).toBe('solid')
})

test('a project task has its options in the row, like one in Unsorted', async ({ app }) => {
  for (const name of ['Shop', 'Blog']) {
    await app.getByRole('link', { name: 'Projects' }).click()
    await app.getByRole('button', { name: 'New project' }).first().click()
    const dialog = app.getByRole('dialog', { name: 'New project' })
    await dialog.getByRole('radio', { name: /No repo yet/ }).check()
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await expect(dialog).toBeHidden()
  }
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Tasks' }).click()
  await app.getByLabel(/^Add a task/).fill('Write the first post')
  await app.keyboard.press('Enter')
  const row = app.getByTestId('task-row')
  await row.getByRole('combobox', { name: /^Priority of/ }).click()
  await app.getByRole('option', { name: 'High' }).click()
  await expect(row.getByRole('combobox', { name: /^Priority of/ })).toContainText('High')
  await row.getByRole('button', { name: /^More for/ }).click()
  await app.getByRole('menuitemradio', { name: 'In Progress' }).click()
  await expect(app.getByRole('heading', { name: /In Progress/ })).toBeVisible()
  await row.getByRole('button', { name: /^More for/ }).click()
  await app.getByRole('menuitem', { name: /Move to another project/ }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Move' }).click()
  await expect(row).toHaveCount(0)
})

test('a status of your own has a colour, shows everywhere, and leaves with its meaning kept', async ({ app }) => {
  await app.getByLabel(/^Write down anything|^Add a task/).or(app.getByRole('link', { name: 'Tasks' })).first().click()
  await app.getByLabel(/^Write down anything/).fill('Try the new lamp')
  await app.keyboard.press('Enter')
  const row = app.getByTestId('task-row')
  await row.getByRole('button', { name: /^More for/ }).click()
  await app.getByRole('menuitem', { name: 'New status…' }).click()
  const form = app.getByRole('dialog', { name: 'New task status' })
  await form.getByLabel('Name').fill('Testing')
  await form.getByRole('combobox', { name: /Works like/ }).click()
  await app.getByRole('option', { name: /In Review/ }).click()
  await form.getByRole('button', { name: 'Add status' }).click()
  await expect(app.getByRole('heading', { name: /Testing/ })).toBeVisible()
  await app.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click()
  await expect(app.getByRole('listitem', { name: 'Testing, 1 tasks' })).toContainText('Try the new lamp')

  await app.getByRole('link', { name: /Settings, signed in/ }).click()
  await app.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Statuses' }).click()
  await app.getByRole('button', { name: 'Actions for “Testing”' }).click()
  await app.getByRole('menuitem', { name: 'Remove…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await app.getByRole('link', { name: 'Tasks' }).first().click()
  await expect(app.getByRole('listitem', { name: 'In Review, 1 tasks' })).toContainText('Try the new lamp')
})

test('a long list has pages, and the view and search work on all of it', async ({ app }) => {
  await app.getByRole('link', { name: 'Notes' }).first().click()
  for (let i = 1; i <= 13; i++) {
    await app.getByRole('textbox', { name: 'Note', exact: true }).fill(`Shelf ${i}`)
    await app.keyboard.press('ControlOrMeta+Enter')
    await expect(app.getByRole('textbox', { name: 'Note', exact: true })).toHaveText('')
  }
  await expect(app.locator('.note')).toHaveCount(12)
  await app.getByRole('button', { name: 'Next page' }).click()
  await expect(app.locator('.note')).toHaveText(/Shelf 1/)
  await app.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Table' }).click()
  await app.getByPlaceholder('Find a note…').fill('shelf 13')
  await expect(app.locator('tbody tr')).toHaveCount(1)
})

test('each page remembers its own view, and an order can be picked in all of them', async ({ app }) => {
  const view = (name: string) => app.getByRole('group', { name: 'View' }).getByRole('button', { name })
  const sort = app.getByRole('combobox', { name: 'Sort by', exact: true })
  await app.getByRole('link', { name: 'Notes' }).first().click()
  for (const text of ['Banana', 'Apple']) {
    await app.getByRole('textbox', { name: 'Note', exact: true }).fill(text)
    await app.keyboard.press('ControlOrMeta+Enter')
    await expect(app.getByRole('textbox', { name: 'Note', exact: true })).toHaveText('')
  }
  await sort.click()
  await app.getByRole('option', { name: 'Note ↑' }).click()
  await view('Table').click()
  await expect(sort).toContainText('Note ↑')
  await expect(app.locator('tbody tr').first()).toContainText('Apple')

  await app.getByRole('link', { name: 'Docs' }).first().click()
  await app.getByRole('link', { name: 'Notes' }).first().click()
  await expect(view('Table')).toHaveAttribute('aria-pressed', 'true')
  await app.reload()
  await expect(view('Table')).toHaveAttribute('aria-pressed', 'true')
})

test('beside the list of docs each side scrolls by itself, and a picture fits its frame', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 700 })
  await app.evaluate(() => { location.hash = '#/inbox/docs' })
  await app.getByRole('heading', { level: 1, name: 'Docs' }).waitFor()
  await expect(app.locator('.main .skel')).toHaveCount(0) // a skeleton takes no input
  // A picture much taller than the screen, a long text, and enough docs for a long list.
  const png = await app.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 2400; const x = c.getContext('2d')!; x.fillStyle = '#335'; x.fillRect(0, 0, 1200, 2400); return c.toDataURL('image/png').split(',')[1] })
  const long = Array.from({ length: 120 }, (_, i) => `Line ${i}\n\n`).join('')
  await app.locator('input[type="file"]').first().setInputFiles([
    { name: 'tall.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, { name: 'long.md', mimeType: 'text/markdown', buffer: Buffer.from(long) },
    { name: 'rows.csv', mimeType: 'text/csv', buffer: Buffer.from(['Name,Size', ...Array.from({ length: 45 }, (_, i) => `Row ${i},${i}`)].join('\n')) },
    ...Array.from({ length: 24 }, (_, i) => ({ name: `note-${i}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`note ${i}`) })),
  ])
  const side = app.getByRole('navigation', { name: 'Docs', exact: true })
  const open = async (name: string) => app.evaluate(async name => {
    const docs = await new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } })
    const id = docs.find(d => (d.file?.name ?? d.title) === name || d.title === name.replace(/\.md$/, ''))?.id
    if (id) location.hash = `#/inbox/docs/${id}`
    return !!id
  }, name)
  const tops = () => app.evaluate(() => ['.main', '.doc-side-list', '.doc-scroll'].map(s => Math.round(document.querySelector(`${s} .scroll-area-inner`)!.scrollTop)))

  await expect.poll(() => open('note-23.txt'), { timeout: 20_000 }).toBe(true) // the last of them is in
  await expect.poll(() => open('tall.png')).toBe(true)
  const frame = app.locator('.img-stage'), picture = frame.locator('img')
  await expect(picture).toBeVisible()
  const f = (await frame.boundingBox())!, p = (await picture.boundingBox())!
  expect(p.y).toBeGreaterThan(f.y)
  expect(p.y + p.height).toBeLessThan(f.y + f.height)
  expect(f.y + f.height).toBeLessThanOrEqual(700)

  await expect.poll(() => open('long.md')).toBe(true)
  await expect(app.getByText('Line 3', { exact: true })).toBeVisible()
  const before = (await tops())[1]
  await app.mouse.move(800, 400)
  await app.mouse.wheel(0, 300)
  await expect.poll(async () => (await tops())[2]).toBeGreaterThan(200)
  expect((await tops()).slice(0, 2)).toEqual([0, before])
  const read = (await tops())[2]
  await side.hover()
  await app.mouse.wheel(0, before ? -5000 : 5000)
  await expect.poll(async () => (await tops())[1]).not.toBe(before)
  await app.waitForTimeout(300)
  expect([(await tops())[0], (await tops())[2]]).toEqual([0, read])
  // Out of list to scroll: the doc still stays where it was.
  await app.mouse.wheel(0, before ? -5000 : 5000)
  await app.waitForTimeout(300)
  expect([(await tops())[0], (await tops())[2]]).toEqual([0, read])

  // The wheel over a table moves the doc too.
  await open('rows.csv')
  await expect(app.getByRole('cell', { name: 'Row 3', exact: true })).toBeVisible()
  await app.mouse.move(800, 400)
  await app.mouse.wheel(0, 400)
  await expect.poll(async () => (await tops())[2]).toBeGreaterThan(200)

  // Another doc changes only the doc: the header and the list are the same ones, and nothing of them loads.
  await app.evaluate(() => {
    const keep = ['.page-head', '.doc-side', '.doc-side-list .scroll-area-inner'].map(s => document.querySelector(s)!)
    const w = window as any
    w.broken = []
    const look = () => { if (keep.some(el => !el.isConnected)) w.broken.push('rebuilt'); if (document.querySelector('.page-head .skel, .doc-side .skel, .page > .skel')) w.broken.push('loading'); w.looking = requestAnimationFrame(look) }
    look()
  })
  for (const name of ['note-3.txt', 'tall.png', 'rows.csv']) { await side.getByRole('link', { name }).click(); await expect(app.getByRole('heading', { level: 1 })).toContainText(name.split('.')[0]); await app.waitForTimeout(700) }
  expect(await app.evaluate(() => { cancelAnimationFrame((window as any).looking); return (window as any).broken })).toEqual([])

  // The list can be hidden: the doc takes its room, the next doc and a reload keep it so, and the same button brings it back.
  const wide = async () => (await app.locator('#root .doc-scroll').boundingBox())!.width
  const was = await wide()
  await side.getByRole('button', { name: 'Hide the list of docs' }).click()
  await expect(side.getByRole('link')).toHaveCount(0)
  await expect.poll(wide).toBeGreaterThan(was + 100)
  await open('note-3.txt')
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(side.getByRole('button', { name: 'Show the list of docs' })).toBeVisible()
  await expect(side.getByRole('link')).toHaveCount(0)
  await side.getByRole('button', { name: 'Show the list of docs' }).press('Enter')
  await expect(side.getByRole('link', { name: 'note-3.txt' })).toBeInViewport()
  await expect.poll(wide).toBe(was)
  if (process.env.OUT) {
    for (const [n, name, w] of [['img', 'tall.png', 1280], ['md', 'long.md', 1280], ['txt', 'note-3.txt', 1280], ['csv', 'rows.csv', 1280], ['img-narrow', 'tall.png', 420], ['md-narrow', 'long.md', 420]] as const) {
      await app.setViewportSize({ width: w, height: 700 }); await open(name); await app.waitForTimeout(900); await app.screenshot({ path: `${process.env.OUT}/doc-${n}.png` })
    }
  }
})
