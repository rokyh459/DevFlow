import { test, expect } from './fixtures'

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
  await app.getByRole('link', { name: 'Inbox' }).focus()
  await expect(app.getByRole('tooltip')).toHaveCount(0) // labelOnly tooltips are hidden from the a11y tree
  await expect(app.locator('.tooltip')).toContainText('Inbox')

  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
  await expect.poll(width).toBe(72)
  await app.keyboard.press('[')
  await expect.poll(width).toBe(272)
  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
  await expect.poll(width).toBe(272)
})

test('a modal traps focus, validates, closes with Escape and returns focus', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/sandbox' })
  const opener = app.getByRole('button', { name: 'Open a form modal' })
  await opener.click()
  const dialog = app.getByRole('dialog', { name: 'New task' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Title')).toBeFocused()

  // Submitting empty: the error is announced and focus goes to the field.
  await dialog.getByRole('button', { name: 'Create task' }).click()
  await expect(dialog.getByText('Give the task a title.')).toBeVisible()
  await expect(dialog.getByLabel('Title')).toBeFocused()
  await expect(dialog.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true')

  // Tab never leaves the dialog.
  for (let i = 0; i < 12; i++) {
    await app.keyboard.press('Tab')
    expect(await app.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true)
  }
  await app.keyboard.press('Shift+Tab')
  expect(await app.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true)

  await app.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('the dropdown searches and picks with the keyboard', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/sandbox' })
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
  await app.evaluate(() => { location.hash = '#/sandbox' })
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

test('the sidebar has an edit mode: rename, hide, move, add and remove groups, and it survives a reload', async ({ app }) => {
  const sidebar = app.getByRole('complementary', { name: 'Sidebar' })
  const group = (id: string) => app.locator(`.nav-group[data-section="${id}"] .nav-link .nav-text`)
  const names = (id: string) => group(id).allTextContents()
  expect(await names('top')).toEqual(['Today', 'Inbox', 'My work', 'Projects'])

  // Outside edit mode, right-click a page to hide it.
  await app.getByRole('link', { name: 'Roadmap' }).click({ button: 'right' })
  await app.getByRole('menuitem', { name: 'Hide from sidebar' }).click()
  await expect(app.getByRole('link', { name: 'Roadmap' })).toHaveCount(0)

  // Edit mode.
  await sidebar.hover()
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  await app.getByRole('textbox', { name: 'Name for Inbox' }).fill('Triage')
  await app.locator('[data-edit-section="plan"] input').fill('Planning')

  // A new group, named straight away, then a page dragged into it by its handle.
  await app.getByRole('button', { name: 'New group' }).click()
  await expect(app.locator('.nav-edit-group').last().locator('input')).toBeFocused()
  await app.keyboard.type('Focus')
  await app.getByRole('button', { name: /^Move Snippets/ }).dragTo(app.locator('.nav-edit-group').last().locator('.nav-edit-empty'))
  await expect(app.locator('.nav-edit-group').last().locator('[data-edit-path="snippets"]')).toHaveCount(1)

  // The keyboard moves a page across groups: Bugs is first in Planning, so ↑ puts it at the end of the top group.
  await app.getByRole('button', { name: /^Move Bugs/ }).focus()
  await app.keyboard.press('ArrowUp')
  await expect(app.locator('[data-edit-section="top"]').locator('..').locator('[data-edit-path="bugs"]')).toHaveCount(1)

  // Removing a group keeps its pages: they join the group before it.
  await app.locator('[data-edit-section="code"]').hover()
  await app.locator('[data-edit-section="code"]').getByRole('button', { name: /Remove group/ }).click()
  await expect(app.locator('[data-edit-section="code"]')).toHaveCount(0)

  // Hidden pages wait at the bottom and come back.
  await app.locator('[data-hidden-path="roadmap"]').hover()
  await app.locator('[data-hidden-path="roadmap"]').getByRole('button', { name: 'Show' }).click()
  await app.getByRole('button', { name: 'Done' }).click()

  const expected = {
    top: ['Today', 'Triage', 'My work', 'Projects', 'Bugs'],
    labels: ['Planning', 'Knowledge', 'Track', 'Focus'],
  }
  const check = async () => {
    expect(await names('top')).toEqual(expected.top)
    expect(await app.locator('.nav-label span').allTextContents()).toEqual(expected.labels)
    await expect(app.getByRole('link', { name: 'Repositories' })).toHaveCount(1) // moved, not lost
    await expect(app.getByRole('link', { name: 'Roadmap' })).toHaveCount(1)
  }
  await check()
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0) // the pre-reload picture has been swapped out
  await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
  await check()
})

test('editing the sidebar keeps its scroll position, even on a page that edit mode hides', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 640 })
  await app.evaluate(() => { location.hash = '#/sandbox' }) // a system page: hidden while editing
  await app.getByRole('heading', { level: 1, name: 'Sandbox' }).waitFor()
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  const scroller = app.locator('.nav-scroll .scroll-area-inner')
  await scroller.evaluate(el => el.scrollTo({ top: 9999 }))
  const before = await scroller.evaluate(el => el.scrollTop)
  expect(before).toBeGreaterThan(0)
  await app.getByRole('button', { name: /^Move Reports/ }).focus()
  await app.keyboard.press('ArrowUp')
  await app.getByRole('button', { name: /^Move Snippets/ }).dragTo(app.locator('[data-edit-path="notes"]'))
  await app.waitForTimeout(200)
  expect(await scroller.evaluate(el => el.scrollTop)).toBe(before)
})

test('dragging in edit mode reorders live, and Esc cancels the drag', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 1100 })
  await app.getByRole('button', { name: 'Edit sidebar' }).click()
  const order = () => app.locator('[data-section="track"] [data-edit-path]').evaluateAll(els => els.map(el => (el as HTMLElement).dataset.editPath))
  expect(await order()).toEqual(['time', 'reports'])
  const handle = (await app.getByRole('button', { name: /^Move Reports/ }).boundingBox())!
  const time = (await app.locator('[data-edit-path="time"]').boundingBox())!
  await app.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await app.mouse.down()
  await app.mouse.move(handle.x + handle.width / 2, time.y + 4, { steps: 6 })
  // Still holding: the list already shows the new order, and the lifted row follows the pointer.
  await expect.poll(order).toEqual(['reports', 'time'])
  await expect(app.locator('[data-edit-path="reports"][data-lifted]')).toHaveCount(1)
  await app.keyboard.press('Escape')
  await app.mouse.up()
  await expect.poll(order).toEqual(['time', 'reports'])
  await app.waitForTimeout(250) // let Reports finish sliding back before grabbing it again

  // Released: the move is saved.
  await app.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await app.mouse.down()
  await app.mouse.move(handle.x + handle.width / 2, time.y + 4, { steps: 6 })
  await app.mouse.up()
  await expect.poll(order).toEqual(['reports', 'time'])
  await expect(app.locator('[data-lifted]')).toHaveCount(0)
})
