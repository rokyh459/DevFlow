import { expect, test } from '../support/fixtures'

test('Enter right after typing in the search of a list chooses the row that was found', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/settings/notifications' })
  const box = app.getByRole('combobox', { name: 'Which sound', exact: true }) // the list has the same name while it closes
  await box.click()
  const search = app.locator('.dropdown-search input')
  await expect(search).toBeFocused()
  const options = app.getByRole('listbox').getByRole('option')
  // Start on the last row, and look for one near the top: the last row is gone once it is found.
  await search.press('End')
  const wanted = (await options.nth(2).innerText()).split('\n')[0].trim()
  // Both keys in one go, faster than a person or a slow test would.
  await search.evaluate(async (input: HTMLInputElement, text) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await Promise.resolve()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  }, wanted)
  await expect(app.getByRole('listbox')).toHaveCount(0)
  await expect(box).toContainText(wanted)
})
