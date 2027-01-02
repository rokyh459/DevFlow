import { expect, test } from '../support/fixtures'

test('a workspace gets a colour of its own, and its letter stays readable on it', async ({ app }, info) => {
  await app.evaluate(() => { location.hash = '#/settings/workspace' })
  const colours = app.getByRole('radiogroup', { name: 'Colour', exact: true }), mark = app.locator('.ws-switch .ws-mark')
  await colours.getByRole('button', { name: 'Custom colour' }).click()
  await app.getByLabel('Hex code').fill('#ffe066')
  await expect(mark).toHaveCSS('background-color', 'rgb(255, 224, 102)')
  await expect(mark).toHaveAttribute('data-ink', 'dark')
  await app.screenshot({ path: info.outputPath('light.png') })
  await app.emulateMedia({ colorScheme: 'dark' })
  await app.screenshot({ path: info.outputPath('dark.png') })
  // The pointer comes back to the button: no tooltip, which would take the first Escape.
  await app.mouse.move(5, 5)
  await colours.getByRole('button', { name: 'Custom colour' }).hover()
  await app.waitForTimeout(1000)
  await expect(app.locator('.auto-tip')).toHaveCount(0)
  await app.keyboard.press('Escape')
  await expect(app.getByLabel('Hex code')).toHaveCount(0)

  await app.reload()
  await expect(mark).toHaveCSS('background-color', 'rgb(255, 224, 102)')
  await expect(colours.getByRole('button', { name: 'Custom colour, #ffe066' })).toBeVisible()
  await expect(colours.getByRole('radio', { checked: true })).toHaveCount(0)
  await colours.getByRole('radio', { name: 'teal' }).click()
  await expect(colours.getByRole('radio', { name: 'teal' })).toBeChecked()
  await expect(colours.getByRole('button', { name: 'Custom colour', exact: true })).toBeVisible()
})
