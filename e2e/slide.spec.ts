import { expect, test } from './fixtures'

test('a row of tabs that doesn’t fit slides by dragging, and a click still opens a tab', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const form = app.getByRole('dialog', { name: 'New project' })
  await form.getByRole('radio', { name: /No repo yet/ }).check()
  await form.getByLabel('Name').fill('Shop')
  await form.getByRole('button', { name: 'Create project' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toContainText('Shop')
  const start = new URL(app.url()).hash
  await app.setViewportSize({ width: 420, height: 860 })
  const tabs = app.getByRole('navigation', { name: 'Project' }), left = () => tabs.evaluate(el => el.scrollLeft)
  const at = (await tabs.getByRole('link', { name: 'Tasks' }).boundingBox())!
  const x = at.x + at.width / 2, y = at.y + at.height / 2

  // Taken by a link: the row follows the mouse, and letting go on the link opens nothing.
  await app.mouse.move(x, y)
  await app.mouse.down()
  await app.mouse.move(x - 120, y, { steps: 6 })
  expect(await left()).toBe(120)
  await app.mouse.up()
  expect(await left()).toBe(120)
  expect(new URL(app.url()).hash).toBe(start)

  // A press that barely moves is a click.
  await app.mouse.move(x - 120, y)
  await app.mouse.down()
  await app.mouse.move(x - 118, y)
  await app.mouse.up()
  await expect.poll(() => new URL(app.url()).hash).toBe(`${start}/tasks`)
  await expect(tabs.getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page')
})
