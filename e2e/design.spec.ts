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
  await app.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect.poll(width).toBe(72)
  await app.keyboard.press('[')
  await expect.poll(width).toBe(272)
  await app.reload()
  await app.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect.poll(width).toBe(272)
})

test('a modal traps focus, validates, closes with Escape and returns focus', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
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

