import { settled, test, expect } from '../support/fixtures'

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
