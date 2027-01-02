import type { Page } from '@playwright/test'
import { test, expect } from '../support/fixtures'

const MONEY = ['Expenses', 'Transactions']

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

test('the sidebar has an edit mode: rename, hide, move, add and remove groups, and it survives a reload', async ({ app }) => {
  const sidebar = app.getByRole('complementary', { name: 'Sidebar' })
  const groups = () => app.locator('.nav-group').evaluateAll(els => els.map(g => [g.querySelector('.nav-label span')?.textContent ?? '', ...[...g.querySelectorAll('.nav-link .nav-text')].map(t => t.textContent)]))
  const money = ['Money', ...MONEY]
  const account = ['GitHub', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations', 'People', 'Account']
  const data = ['Data', 'Databases', 'Caches', 'Object storage', 'API']
  await addProjects(app, ['Alpha', 'Beta', 'Gamma'])
  expect(await groups()).toEqual([['', 'Home', 'Projects', 'Snippets', 'Skills', 'Approvals', 'Passwords'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], money, ['Everything',
    'Tasks', 'Docs', 'Notes'], ['Your projects', 'Alpha', 'Beta', 'Gamma'], account, data])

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
  const expected = [['', 'Home', 'Projects', 'Skills', 'Approvals', 'Passwords'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], money, ['Everything', 'Tasks', 'Papers',
    'Notes', 'Alpha'], ['Your projects', 'Beta'], account, data, ['Clients', 'Gamma']]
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
  await expect.poll(groups).toEqual([['', 'Home', 'Projects', 'Skills', 'Approvals', 'Passwords'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], money, ['Everything', 'Tasks',
    'Papers', 'Notes', 'Alpha', 'Beta'], account, data, ['Clients', 'Gamma', 'Delta']])

  // Reset goes back to the start.
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('button', { name: 'Reset' }).click()
  await app.getByRole('button', { name: 'Done' }).click()
  await expect.poll(groups).toEqual([['', 'Home', 'Projects', 'Snippets', 'Skills', 'Approvals', 'Passwords'], ['Routine', 'Today', 'Routines', 'Insights', 'Journal'], money,
    ['Everything', 'Tasks', 'Docs', 'Notes'], ['Your projects', 'Alpha', 'Beta', 'Gamma', 'Delta'], account, data])
})

test('dragging in edit mode reorders live, and Esc cancels the drag', async ({ app }) => {
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  const order = () => app.locator('[data-section="top"] [data-edit-path]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.editPath))
  const start = ['home', 'projects', 'snippets', 'skills', 'approvals', 'passwords'], moved = ['home', 'snippets', 'projects', 'skills', 'approvals', 'passwords']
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
  await expect(app.locator('.nav-link .nav-text')).toHaveText(['Home', 'Projects', 'Snippets', 'Skills', 'Approvals', 'Passwords', 'Today', 'Routines', 'Insights', 'Journal', ...MONEY,
    'Tasks', 'Docs', 'Notes', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations',
      'People', 'Account', 'Databases', 'Caches', 'Object storage', 'API'])
  await expect(app.locator('.nav-label span')).toContainText(['Triage'])
})

test('a sidebar with Google above the projects gets it below them, and Unsorted is called Everything', async ({ app }) => {
  await app.evaluate(() => localStorage.setItem('devflow-nav', JSON.stringify({ version: 5, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets'] }, { id: 'unsorted', name: 'Unsorted', items: ['inbox', 'inbox/docs', 'inbox/notes'] }, { id: 'google', name: 'Google', items: ['google/gmail'] }, { id: 'projects', name: 'Your projects', items: [] }], labels: {}, hidden: [], folded: [] })))
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(app.locator('[data-section="unsorted"] .nav-label span')).toHaveText('Everything')
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('textbox', { name: 'Name for Notes' }).fill('Jots') // any edit saves the layout
  expect(await app.evaluate(() => JSON.parse(localStorage.getItem('devflow-nav')!).sections.map((s: { id: string }) => s.id))).toEqual(['top', 'routine', 'money', 'unsorted', 'projects', 'github', 'google', 'tools'])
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
  await expect(app.locator('.nav-link .nav-text')).toHaveText(['Snippets', 'Skills', 'Approvals', 'Home', 'Projects', 'Passwords', 'Today', 'Routines', 'Insights', 'Journal', ...MONEY,
    'Tasks', 'Docs', 'Notes', 'Profile', 'Notifications', 'Pull requests', 'Issues', 'Search GitHub', 'Repositories', 'Stars', 'Gists', 'Project boards', 'Packages', 'Organizations',
      'People', 'Account', 'Databases', 'Caches', 'Object storage', 'API'])
  await expect(app.locator('[data-section="unsorted"] .nav-label span')).toHaveText('Triage')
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
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Skills', 'Approvals', 'Passwords'])
  const box = (await row('Skills').boundingBox())!
  // Held near its top edge: what counts is where the row is, not the pointer.
  await app.mouse.move(box.x + 60, box.y + 5)
  await app.mouse.down()
  await app.mouse.move(box.x + 60, box.y + 5 + box.height * 0.6, { steps: 6 })
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Approvals', 'Skills', 'Passwords'])
  await expect(row('Skills').locator('.nav-more')).toHaveCSS('opacity', '0')
  await expect(row('Skills').locator('.nav-link')).not.toBeFocused()
  await app.mouse.up()
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect.poll(order).toEqual(['Home', 'Projects', 'Snippets', 'Approvals', 'Skills', 'Passwords'])
})
