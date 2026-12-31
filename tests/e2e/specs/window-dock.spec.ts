import { settled, test, expect } from '../support/fixtures'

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
