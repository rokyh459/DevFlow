import type { Page } from '@playwright/test'
import { settled, test, expect } from './fixtures'

test('the sidebar collapses, resizes and keeps both after a reload', async ({ app }) => {
  const sidebar = app.getByRole('complementary', { name: 'Sidebar' })
  const width = () => sidebar.evaluate(el => Math.round(el.getBoundingClientRect().width))
  expect(await width()).toBe(240)

  // Resize with the keyboard: the handle is a focusable separator.
  const handle = app.getByRole('separator', { name: 'Resize sidebar' })
  await handle.focus()
  await app.keyboard.press('ArrowRight')
  await app.keyboard.press('ArrowRight')
  await expect.poll(width).toBe(272)
  await expect(handle).toHaveAttribute('aria-valuenow', '272')

  // Drag it narrower than the snap point: it collapses into the icon rail.
  const box = (await handle.boundingBox())!
  await app.mouse.move(box.x + 5, box.y + 200)
  await app.mouse.down()
  await app.mouse.move(box.x - 60, box.y + 200, { steps: 4 })
  await app.mouse.move(80, box.y + 200, { steps: 4 })
  await app.mouse.up()
  await expect.poll(width).toBe(72)
  await expect(sidebar).toHaveAttribute('data-rail', 'true')

  // In the rail, labels become tooltips.
  await app.getByRole('link', { name: 'Notes' }).focus()
  await expect(app.getByRole('tooltip')).toHaveCount(0) // labelOnly tooltips are hidden from the a11y tree
  await expect(app.locator('.tooltip')).toContainText('Notes')

  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect.poll(width).toBe(72)
  await app.keyboard.press('[')
  await expect.poll(width).toBe(272)
  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect.poll(width).toBe(272)
})

test('a question starts on Cancel, moves like any window, closes with Escape and returns focus', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const opener = app.getByRole('button', { name: 'Open a confirmation' })
  await opener.click()
  const dialog = app.getByRole('dialog', { name: /Delete/ })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  for (const name of ['Put at the side', 'Minimize', 'Close']) await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible()
  await settled(app)
  const bar = (await dialog.locator('.win-bar').boundingBox())!
  await app.mouse.move(bar.x + 60, bar.y + 20)
  await app.mouse.down()
  await app.mouse.move(bar.x + 160, bar.y + 70, { steps: 4 })
  await app.mouse.up()
  const moved = (await dialog.locator('.win-bar').boundingBox())!
  expect([Math.round(moved.x - bar.x), Math.round(moved.y - bar.y)]).toEqual([100, 50])
  await app.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('windows: several at once, minimized into the dock with what was typed, and nothing lost without asking', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const opener = app.getByRole('button', { name: 'Open a window' })
  await opener.click()
  const first = app.getByRole('dialog', { name: 'New task' })
  await expect(first.getByLabel('Title')).toBeFocused()

  // Submitting empty: the error shows and focus goes to the field.
  await first.getByRole('button', { name: 'Create task' }).click()
  await expect(first.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true')
  await expect(first.getByLabel('Title')).toBeFocused()

  // Nothing typed: Escape closes it, and focus goes back.
  await app.keyboard.press('Escape')
  await expect(first).toHaveCount(0)
  await expect(opener).toBeFocused()

  // With something typed Escape only puts it away.
  await opener.click()
  await first.getByLabel('Title').fill('Half typed')
  await app.keyboard.press('Escape')
  await expect(first).toBeHidden()
  const dock = app.getByRole('navigation', { name: 'Minimized windows' })
  await expect(dock.getByRole('button', { name: /^Half typed/ })).toBeVisible()

  // A second one next to it, on another page. The first is still there.
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
  await app.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'New project' }).click()
  await expect(app.getByRole('dialog', { name: 'New project' })).toBeVisible()
  await dock.getByRole('button', { name: /^Half typed/ }).click()
  await expect(first.getByLabel('Title')).toHaveValue('Half typed')
  await expect(app.getByRole('dialog')).toHaveCount(2)

  // It moves by its title bar.
  await settled(app)
  const bar = (await first.locator('.win-bar').boundingBox())!
  await app.mouse.move(bar.x + 60, bar.y + 20)
  await app.mouse.down()
  await app.mouse.move(bar.x + 160, bar.y + 70, { steps: 4 })
  await app.mouse.up()
  const moved = (await first.locator('.win-bar').boundingBox())!
  expect([Math.round(moved.x - bar.x), Math.round(moved.y - bar.y)]).toEqual([100, 50])

  // Any edge resizes it, and the opposite one stays where it is.
  const was = (await first.boundingBox())!
  await app.mouse.move(was.x - 1, was.y + was.height / 2)
  await app.mouse.down()
  await app.mouse.move(was.x - 81, was.y + was.height / 2, { steps: 4 })
  await app.mouse.up()
  const wider = (await first.boundingBox())!
  expect([wider.width - was.width, wider.x + wider.width - was.x - was.width].map(Math.round)).toEqual([80, 0])

  // Closing asks first.
  await first.getByRole('button', { name: 'Close', exact: true }).click()
  const ask = app.getByRole('dialog', { name: /Close “Half typed”/ })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(first.getByLabel('Title')).toHaveValue('Half typed')
  await first.getByRole('button', { name: 'Close', exact: true }).click()
  await ask.getByRole('button', { name: 'Close and lose it' }).click()
  await expect(first).toHaveCount(0)
})

test('the dock moves anywhere by dragging, is kept there, a click still opens, and it goes home near its place', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  await app.getByRole('button', { name: 'Open a window' }).click()
  await app.getByRole('dialog', { name: 'New task' }).getByLabel('Title').fill('Kept for later')
  await app.keyboard.press('Escape')
  const dock = app.getByRole('navigation', { name: 'Minimized windows' })
  const item = dock.getByRole('button', { name: /^Kept for later/ })
  await expect(item).toBeVisible()
  await settled(app)

  // Dragged by an item, it follows the pointer and the item doesn't open.
  const was = (await dock.boundingBox())!
  const grab = (await item.boundingBox())!
  await app.mouse.move(grab.x + 30, grab.y + 10)
  await app.mouse.down()
  await app.mouse.move(grab.x - 170, grab.y - 290, { steps: 8 })
  await app.mouse.up()
  await expect(dock).not.toHaveAttribute('data-dragging')
  await expect.poll(async () => { const b = (await dock.boundingBox())!; return [Math.round(b.x - was.x), Math.round(b.y - was.y)] }).toEqual([-200, -300])
  await expect(app.getByRole('dialog', { name: 'New task' })).toBeHidden()
  const put = (await dock.boundingBox())!

  // Off the screen: it slides back in.
  const grip = (await dock.locator('.dock-grip').boundingBox())!
  await app.mouse.move(grip.x + 5, grip.y + 10)
  await app.mouse.down()
  await app.mouse.move(-400, grip.y + 10, { steps: 8 })
  await app.mouse.up()
  await expect.poll(async () => Math.round((await dock.boundingBox())!.x)).toBe(8)
  await app.mouse.move(8 + 5, grip.y + 10)
  await app.mouse.down()
  await app.mouse.move(put.x + 5, grip.y + 10, { steps: 8 })
  await app.mouse.up()

  // Kept in this browser for next time (a window from this page isn't brought back after a reload, so it's read here).
  await expect.poll(() => app.evaluate(() => JSON.parse(localStorage.getItem('dock-place')!))).toEqual({ x: Math.round(put.x), y: Math.round(put.y) })

  // A click is still a click.
  await item.click()
  await expect(app.getByRole('dialog', { name: 'New task' }).getByLabel('Title')).toHaveValue('Kept for later')
  await app.keyboard.press('Escape')
  await expect(item).toBeVisible()

  // Let go near its first place: back at the bottom middle, and not kept anymore.
  const now = (await dock.boundingBox())!
  await app.mouse.move(now.x + 5, now.y + now.height / 2)
  await app.mouse.down()
  await app.mouse.move(was.x + 15, was.y + was.height / 2, { steps: 8 })
  await app.mouse.up()
  await expect.poll(() => app.evaluate(() => localStorage.getItem('dock-place'))).toBeNull()
  await expect.poll(async () => { const b = (await dock.boundingBox())!; return [Math.round(b.x), Math.round(b.y)] }).toEqual([Math.round(was.x), Math.round(was.y)])
})

test('the dropdown searches and picks with the keyboard', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const trigger = app.getByRole('combobox', { name: 'Project (searchable)' })
  await trigger.focus()
  await app.keyboard.press('Enter')
  const listbox = app.getByRole('listbox')
  await expect(listbox).toBeVisible()
  await app.keyboard.type('pipe')
  await expect(app.getByRole('option')).toHaveCount(1)
  await expect(app.getByRole('option', { name: 'Data pipeline' })).toBeVisible()
  await app.keyboard.press('Enter')
  await expect(listbox).toBeHidden()
  await expect(trigger).toHaveText(/Data pipeline/)
  await expect(trigger).toBeFocused()

  // Typing on the closed trigger opens it with the search filled in; Escape closes without choosing.
  await app.keyboard.type('bil')
  await expect(app.getByRole('option', { name: 'Billing service' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(trigger).toHaveText(/Data pipeline/)

  // Several values.
  const labels = app.getByRole('combobox', { name: 'Labels (several)' })
  await labels.click()
  await app.getByRole('option', { name: 'docs' }).click()
  await expect(app.getByRole('option', { name: 'docs' })).toHaveAttribute('aria-selected', 'true')
  await app.keyboard.press('Escape')
  await expect(labels).toHaveText(/3 selected/)
})

test('tooltips show on keyboard focus and Escape hides them', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const button = app.getByRole('button', { name: 'Long text wraps' })
  await button.focus()
  await app.keyboard.press('Shift+Tab')
  await app.keyboard.press('Tab')
  // The previous button's tooltip may still be fading out; pick this one.
  const tip = app.getByRole('tooltip', { name: /^Connect a GitHub repo/ })
  await expect(tip).toHaveText('Connect a GitHub repo to back up and share this workspace with your team.')
  await expect(button).toHaveAttribute('aria-describedby', await tip.getAttribute('id') as string)
  await app.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  await expect(button).toBeFocused()
})

const addProjects = async (app: Page, names: string[]) => {
  for (const name of names) {
    await app.getByRole('button', { name: 'New project' }).first().click()
    const dialog = app.getByRole('dialog', { name: 'New project' })
    await dialog.getByRole('radio', { name: /No repo yet/ }).check()
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await expect(app.getByRole('heading', { level: 1 })).toContainText(name)
  }
}

test('the sidebar has an edit mode: rename, hide, move, add and remove groups, and it survives a reload', async ({ app }) => {
  const sidebar = app.getByRole('complementary', { name: 'Sidebar' })
  const groups = () => app.locator('.nav-group').evaluateAll(els => els.map(g => [g.querySelector('.nav-label span')?.textContent ?? '', ...[...g.querySelectorAll('.nav-link .nav-text')].map(t => t.textContent)]))
  const account = ['GitHub', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations', 'People', 'Account']
  const data = ['Data', 'Databases', 'Caches', 'Object storage', 'API']
  await addProjects(app, ['Alpha', 'Beta', 'Gamma'])
  expect(await groups()).toEqual([['', 'Home', 'Projects', 'Snippets', 'Skills', 'Approvals'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], ['Everything', 'Tasks', 'Docs', 'Notes'], ['Your projects', 'Alpha', 'Beta', 'Gamma'], account, data])

  // Outside edit mode, right-click to hide.
  for (const name of ['Snippets', 'Beta']) {
    await sidebar.getByRole('link', { name, exact: true }).click({ button: 'right' })
    await app.getByRole('menuitem', { name: 'Hide from sidebar' }).click()
    await expect(sidebar.getByRole('link', { name, exact: true })).toHaveCount(0)
  }

  // Edit mode: names of pages and groups. A project's name is the project's own.
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('textbox', { name: 'Name for Docs' }).fill('')
  await app.getByRole('textbox', { name: 'Name for Docs' }).pressSequentially('Papers')
  await expect(app.getByRole('textbox', { name: 'Name for Alpha' })).toHaveCount(0)

  // A new group, named straight away, then a project dragged into it by its handle.
  await app.getByRole('button', { name: 'New group' }).click()
  const last = app.locator('.nav-edit-group').last()
  await expect(last.locator('input')).toBeFocused()
  await app.keyboard.type('Clients')
  await app.getByRole('button', { name: /^Move Gamma/ }).dragTo(last.locator('.nav-edit-empty'))
  await expect(last.locator('.nav-edit-name')).toHaveText(['Gamma'])

  // The keyboard moves across groups: Alpha is first in its group, so ↑ puts it at the end of the one above.
  await app.getByRole('button', { name: /^Move Alpha/ }).focus()
  await app.keyboard.press('ArrowUp')
  await expect(app.locator('[data-section="unsorted"] .nav-edit-name')).toHaveText(['Alpha'])

  // Hidden things wait at the bottom and come back where they belong.
  const hidden = app.locator('.nav-edit-hidden .nav-edit-row')
  await expect(hidden).toHaveCount(2)
  await hidden.filter({ hasText: 'Beta' }).hover()
  await hidden.filter({ hasText: 'Beta' }).getByRole('button', { name: 'Show' }).click()
  await app.getByRole('button', { name: 'Done' }).click()

  // Approvals is always there.
  const expected = [['', 'Home', 'Projects', 'Skills', 'Approvals'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], ['Everything', 'Tasks', 'Papers', 'Notes', 'Alpha'], ['Your projects', 'Beta'], account, data, ['Clients', 'Gamma']]
  expect(await groups()).toEqual(expected)
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0) // the pre-reload picture has been swapped out
  await expect.poll(groups).toEqual(expected)

  // Removing a group keeps what was in it, and a new project still finds a place.
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  const own = app.locator('[data-edit-section="projects"]')
  await own.hover()
  await own.getByRole('button', { name: /Remove group/ }).click()
  // The first Escape may only close the button's tooltip.
  await expect(async () => { await app.keyboard.press('Escape'); expect((await groups()).length).toBeGreaterThan(0) }).toPass()
  await app.evaluate(() => { location.hash = '#/projects' })
  await app.getByRole('heading', { level: 1, name: 'Projects' }).waitFor()
  await addProjects(app, ['Delta'])
  await expect.poll(groups).toEqual([['', 'Home', 'Projects', 'Skills', 'Approvals'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], ['Everything', 'Tasks', 'Papers', 'Notes', 'Alpha', 'Beta'], account, data, ['Clients', 'Gamma', 'Delta']])

  // Reset goes back to the start.
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('button', { name: 'Reset' }).click()
  await app.getByRole('button', { name: 'Done' }).click()
  await expect.poll(groups).toEqual([['', 'Home', 'Projects', 'Snippets', 'Skills', 'Approvals'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], ['Everything', 'Tasks', 'Docs', 'Notes'], ['Your projects', 'Alpha', 'Beta', 'Gamma', 'Delta'], account, data])
})

test('dragging in edit mode reorders live, and Esc cancels the drag', async ({ app }) => {
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  const order = () => app.locator('[data-section="top"] [data-edit-path]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.editPath))
  const start = ['home', 'projects', 'snippets', 'skills', 'approvals'], moved = ['home', 'snippets', 'projects', 'skills', 'approvals']
  expect(await order()).toEqual(start)
  const handle = (await app.getByRole('button', { name: /^Move Snippets/ }).boundingBox())!
  const above = (await app.locator('[data-edit-path="projects"]').boundingBox())!
  const x = handle.x + handle.width / 2
  const drag = async () => {
    await app.mouse.move(x, handle.y + handle.height / 2)
    await app.mouse.down()
    await app.mouse.move(x, above.y + 4, { steps: 6 })
  }
  // Still holding: the list already shows the new order, and the lifted row follows the pointer.
  await drag()
  await expect.poll(order).toEqual(moved)
  await expect(app.locator('[data-edit-path="snippets"][data-lifted]')).toHaveCount(1)
  await app.keyboard.press('Escape')
  await app.mouse.up()
  await expect.poll(order).toEqual(start)
  await app.waitForTimeout(250) // let it finish sliding back before grabbing it again

  // Released: the move is saved.
  await drag()
  await app.mouse.up()
  await expect.poll(order).toEqual(moved)
  await expect(app.locator('[data-lifted]')).toHaveCount(0)
})

test('a sidebar arranged before v3 starts over, keeping the names of pages that stayed', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('devflow-nav', JSON.stringify({ version: 2, sections: [{ id: 'track', name: 'Track', items: ['time', 'inbox'] }], labels: { inbox: 'Triage', time: 'Hours' }, hidden: ['bugs'], folded: [] })))
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('.nav-link .nav-text')).toHaveText(['Home', 'Projects', 'Snippets', 'Skills', 'Approvals', 'Today', 'Routines', 'Insights', 'Journal', 'Tasks', 'Docs', 'Notes', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations', 'People', 'Account', 'Databases', 'Caches', 'Object storage', 'API'])
  await expect(app.locator('.nav-label span')).toContainText(['Triage'])
})

test('a sidebar with Google above the projects gets it below them, and Unsorted is called Everything', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('devflow-nav', JSON.stringify({ version: 5, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets'] }, { id: 'unsorted', name: 'Unsorted', items: ['inbox', 'inbox/docs', 'inbox/notes'] }, { id: 'google', name: 'Google', items: ['google/gmail'] }, { id: 'projects', name: 'Your projects', items: [] }], labels: {}, hidden: [], folded: [] })))
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('[data-section="unsorted"] .nav-label span')).toHaveText('Everything')
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('textbox', { name: 'Name for Notes' }).fill('Jots') // any edit saves the layout
  expect(await app.evaluate(() => JSON.parse(localStorage.getItem('devflow-nav')!).sections.map((s: { id: string }) => s.id))).toEqual(['top', 'routine', 'unsorted', 'projects', 'github', 'google', 'tools'])
})

test('a sidebar from when the GitHub account was one page gets it as a group below the projects, hidden if it was', async ({ app }) => {
  const before = (hidden: string[]) => app.evaluate(hidden => localStorage.setItem('devflow-nav', JSON.stringify({ version: 6, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets', 'github'].filter(p => !hidden.includes(p)) }, { id: 'projects', name: 'Your projects', items: [] }, { id: 'unsorted', name: 'Everything', items: ['inbox', 'inbox/docs', 'inbox/notes'] }], labels: { github: 'Mine' }, hidden, folded: [] })), hidden)
  await before([])
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('[data-section="projects"] + [data-section="github"] .nav-label span')).toHaveText('Mine')
  await expect(app.locator('[data-section="github"] .nav-link')).toHaveCount(13)
  await before(['github'])
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('[data-section="unsorted"]')).toBeVisible()
  await expect(app.locator('[data-section="github"]')).toHaveCount(0)
})

test('pages added to the GitHub group go under the profile, where the person moved it, and stay hidden with the rest', async ({ app }) => {
  const old = ['github', 'github/repositories', 'github/stars', 'github/gists', 'github/projects', 'github/packages', 'github/organizations', 'github/people', 'github/settings']
  const before = (items: string[], hidden: string[]) => app.evaluate(([items, hidden]) => localStorage.setItem('devflow-nav', JSON.stringify({ version: 7, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets'] }, { id: 'mine', name: 'Mine', items }, { id: 'projects', name: 'Your projects', items: [] }], labels: {}, hidden, folded: [] })), [items, hidden])
  await before(['github/stars', 'github', ...old.slice(3)], ['github/repositories'])
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('[data-section="mine"] .nav-text')).toContainText(['Stars', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Gists'])
  await before([], old)
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('.nav-link', { hasText: 'Home' })).toBeVisible()
  await expect(app.locator('.nav-link', { hasText: 'Notifications' })).toHaveCount(0)
})

test('a sidebar from when Unsorted was one page gets it as a group, with its name', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('devflow-nav', JSON.stringify({ version: 3, sections: [{ id: 'top', name: '', items: ['snippets', 'inbox', 'home', 'projects'] }, { id: 'projects', name: 'Mine', items: [] }], labels: { inbox: 'Triage' }, hidden: [], folded: [] })))
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('.nav-link .nav-text')).toHaveText(['Snippets', 'Skills', 'Approvals', 'Home', 'Projects', 'Today', 'Routines', 'Insights', 'Journal', 'Tasks', 'Docs', 'Notes', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations', 'People', 'Account', 'Databases', 'Caches', 'Object storage', 'API'])
  await expect(app.locator('[data-section="unsorted"] .nav-label span')).toHaveText('Triage')
})

test('settings show one section at a time, picked in the list beside it', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.evaluate(() => { location.hash = '#/settings' })
  const nav = app.getByRole('navigation', { name: 'Settings sections' }), current = nav.locator('[aria-current]')
  await expect(current).toHaveText('GitHub')
  await expect(app.locator('.set-section')).toHaveCount(1)
  for (const [name, id] of [['Statuses', 'statuses'], ['Google', 'connections'], ['Notifications', 'notifications'], ['Your data', 'data'], ['Backup', 'backup']]) {
    await nav.getByRole('link', { name }).click()
    await expect(current).toHaveText(name)
    await expect(app).toHaveURL(new RegExp(`#/settings/${id}$`))
    await expect(app.locator('.set-section')).toHaveCount(1)
    await expect(app.locator(`#settings-${id}`)).toBeVisible()
  }
  // The list and the section stay side by side, centred on a wide screen.
  await app.setViewportSize({ width: 1920, height: 900 })
  const [list, main] = await Promise.all([nav.boundingBox(), app.locator('.set-main').boundingBox()])
  expect(main!.x).toBeGreaterThan(list!.x + list!.width)
})

test('a sound of one’s own: add a file, pick the part that plays, and it is the popup’s sound', async ({ app }) => {
  const sound = app.getByRole('combobox', { name: 'Which sound', exact: true }) // the list has the same name while it closes
  // Six seconds of a tone, as a WAV file.
  const rate = 8000, n = rate * 6, wav = Buffer.alloc(44 + n * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 20000), 44 + i * 2)
  await app.evaluate(() => { location.hash = '#/settings/notifications' })
  await sound.click()
  await app.getByRole('option', { name: 'Add your own…' }).click()
  const dialog = app.locator('.win', { hasText: 'Your own sound' })
  await dialog.locator('input[type=file]').first().setInputFiles({ name: 'ding.wav', mimeType: 'audio/wav', buffer: wav })
  const end = dialog.getByRole('slider', { name: 'Where it ends' })
  await expect(end).toHaveAttribute('aria-valuenow', '3')
  await end.focus()
  await app.keyboard.press('Shift+ArrowLeft')
  await expect(end).toHaveAttribute('aria-valuenow', '2.5')
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('ding')
  await dialog.getByRole('button', { name: 'Use this sound' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sound).toContainText('ding')
  // Playing one from the list neither picks it nor closes the list.
  await sound.click()
  await app.getByRole('option', { name: 'Bell' }).hover()
  await app.getByRole('button', { name: 'Play “Bell”' }).click()
  await expect(app.getByRole('option', { name: 'Bell' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(sound).toContainText('ding')
  // Edit it again, then delete it: the system's sound is back.
  await app.getByRole('button', { name: 'Edit your sound' }).click()
  const editor = app.locator('.win', { hasText: 'Edit “ding”' })
  await expect(editor.getByRole('slider', { name: 'Where it ends' })).toHaveAttribute('aria-valuenow', '2.5')
  await editor.getByRole('button', { name: 'Delete' }).click()
  await expect(sound).toContainText('Your system’s')
})

test('projects in the sidebar: dragged without edit mode, pinned to the top, and only the first five until Show more', async ({ app }) => {
  await addProjects(app, ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'])
  await app.evaluate(() => { location.hash = '#/home' })
  const group = app.locator('.nav-group[data-section="projects"]')
  const names = () => group.locator('.nav-item-fold:not([data-folded]) .nav-link .nav-text').allTextContents()
  await expect.poll(names).toEqual(['One', 'Two', 'Three', 'Four', 'Five'])
  await group.getByRole('button', { name: 'Show 2 more projects' }).click()
  await expect.poll(names).toEqual(['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'])

  await group.getByRole('link', { name: 'Seven' }).click({ button: 'right' })
  await app.getByRole('menuitem', { name: 'Pin to the top' }).click()
  await group.getByRole('button', { name: 'Show fewer projects' }).click()
  await expect.poll(names).toEqual(['Seven', 'One', 'Two', 'Three', 'Four'])
  await app.waitForTimeout(400) // the rows have finished sliding

  // Dragged by the row itself. Letting go doesn't open it.
  const from = (await group.getByRole('link', { name: 'Three' }).boundingBox())!, to = (await group.getByRole('link', { name: 'One' }).boundingBox())!
  await app.mouse.move(from.x + 40, from.y + from.height / 2)
  await app.mouse.down()
  await app.mouse.move(to.x + 40, to.y + 4, { steps: 8 })
  await expect(group.locator('.nav-item-fold[data-lifted]')).toHaveCount(1)
  await app.mouse.up()
  await expect.poll(names).toEqual(['Seven', 'Three', 'One', 'Two', 'Four'])
  expect(await app.evaluate(() => location.hash)).toBe('#/home')

  // A finished project leaves the sidebar.
  await group.getByRole('link', { name: 'Two' }).click({ button: 'right' })
  await app.getByRole('menuitem', { name: 'Change status' }).click()
  await app.getByRole('menuitemradio', { name: 'Done' }).click()
  await expect.poll(names).toEqual(['Seven', 'Three', 'One', 'Four', 'Five'])
})

test('a held row opens a gap as soon as it is halfway to the next place, also between Skills and Approvals', async ({ app }) => {
  const top = app.locator('.nav-group[data-section="top"]'), row = (name: string) => top.locator('.nav-item-fold', { hasText: name })
  const order = () => top.locator('.nav-link .nav-text').allTextContents()
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Skills', 'Approvals'])
  const box = (await row('Skills').boundingBox())!
  // Held near its top edge: what counts is where the row is, not the pointer.
  await app.mouse.move(box.x + 60, box.y + 5)
  await app.mouse.down()
  await app.mouse.move(box.x + 60, box.y + 5 + box.height * 0.6, { steps: 6 })
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Approvals', 'Skills'])
  await expect(row('Skills').locator('.nav-more')).toHaveCSS('opacity', '0')
  await expect(row('Skills').locator('.nav-link')).not.toBeFocused()
  await app.mouse.up()
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Approvals', 'Skills'])
})

test('a colour theme is chosen in Settings, works at once, and is there after a reload', async ({ app }) => {
  const accent = () => app.evaluate(() => { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent'); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)] })
  await app.evaluate(() => { location.hash = '#/settings/appearance' })
  await expect(app.getByRole('radio', { name: 'Blue' })).toBeChecked()
  const [r0, , b0] = await accent()
  expect(b0).toBeGreaterThan(r0)
  await app.getByText('Crimson', { exact: true }).click()
  const [r, g, b] = await accent()
  expect(r).toBeGreaterThan(Math.max(g, b) + 60)
  await app.getByText('Onyx', { exact: true }).click()
  expect(new Set(await accent()).size).toBe(1)
  await app.reload()
  await expect(app.locator('html')).toHaveAttribute('data-palette', 'onyx')
  await expect(app.getByRole('radio', { name: 'Onyx' })).toBeChecked()
})

test('the bar for selected rows is dark in every colour theme, and its count stands out on it', async ({ app }) => {
  for (const palette of ['blue', 'violet', 'emerald', 'amber', 'crimson', 'onyx']) for (const theme of ['light', 'dark']) {
    const [bar, count] = await app.evaluate(([p, t]) => {
      Object.assign(document.documentElement.dataset, { palette: p, theme: t })
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const light = (name: string) => {
        c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name); c.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return [light('--dock-bg'), light('--dock-count')]
    }, [palette, theme])
    expect(bar, `${palette} ${theme}`).toBeLessThan(0.05)
    expect((count + 0.05) / (bar + 0.05), `${palette} ${theme}`).toBeGreaterThan(2.5)
  }
})
