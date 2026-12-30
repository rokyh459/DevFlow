import { expect, test } from '../support/fixtures'

test('the focus timer is dragged to another place, stays there, and goes back to its corner', async ({ app, extensionId }) => {
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.goto(`chrome-extension://${extensionId}/index.html#/routine`)
  await app.getByRole('button', { name: 'Focus', exact: true }).click()
  await app.getByRole('dialog', { name: 'Focus timer' }).getByRole('button', { name: 'Start', exact: true }).click()
  const pill = app.getByRole('region', { name: 'Focus timer' }), box = async () => (await pill.boundingBox())!
  await expect(pill).toBeVisible()
  await expect(app.getByRole('dialog', { name: 'Focus timer' })).toHaveCount(0)
  const home = await box()
  const drag = async (x: number, y: number) => {
    const b = await box()
    await app.mouse.move(b.x + 60, b.y + b.height / 2)
    await app.mouse.down()
    await app.mouse.move(x + 60, y + b.height / 2, { steps: 8 })
    await app.mouse.up()
  }
  await drag(400, 200)
  await expect.poll(async () => Math.abs((await box()).x - 400) + Math.abs((await box()).y - 200)).toBeLessThan(6)
  if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/timer.png`, animations: 'disabled' })
  await app.reload()
  await expect.poll(async () => Math.abs((await box()).x - 400) + Math.abs((await box()).y - 200)).toBeLessThan(6)

  // Its buttons still work, and pressing one twice doesn't send it back.
  await pill.getByRole('button', { name: '5 minutes more' }).dblclick()
  await pill.getByRole('button', { name: 'Pause the timer' }).click()
  await expect(pill).toContainText('Paused')
  expect(Math.abs((await box()).y - 200)).toBeLessThan(6)

  // Never outside the window, also when that gets smaller.
  await drag(3000, 3000)
  await app.setViewportSize({ width: 390, height: 600 })
  await expect.poll(async () => { const b = await box(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= 390 && b.y + b.height <= 600 }).toBe(true)
  await app.setViewportSize({ width: 1280, height: 800 })

  const before = await box()
  await pill.getByRole('button', { name: 'Move the timer' }).press('ArrowLeft')
  await app.keyboard.press('ArrowUp')
  await expect.poll(async () => { const b = await box(); return Math.round(before.x - b.x) + Math.round(before.y - b.y) }).toBe(40)
  await pill.getByRole('timer').dblclick()
  await expect.poll(async () => Math.round((await box()).y - home.y)).toBe(0)
  await expect(pill).not.toHaveAttribute('data-placed')

  // From the corner by the keys too: it keeps the focus.
  await pill.getByRole('button', { name: 'Move the timer' }).press('ArrowUp')
  await expect(pill.getByRole('button', { name: 'Move the timer' })).toBeFocused()
})
