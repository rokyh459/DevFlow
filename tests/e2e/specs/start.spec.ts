import { expect, test } from '../support/fixtures'

/** The app opened straight at what a module gives: modules have to be known before the first page is drawn. */
test('a page and a settings section of a module open by their address, also after a reload', async ({ app }) => {
  const errors: string[] = []
  app.on('pageerror', e => errors.push(e.message))
  for (const [hash, title] of [['settings/routine', 'Routine'], ['settings/agents', 'AI agents'], ['snippets', 'Snippets']]) {
    await app.goto(new URL(`#/${hash}`, app.url()).href)
    await app.reload()
    await expect(app.getByRole('heading', { name: title, exact: true }).first()).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('the search opens from the shell, which hands it to the parts below', async ({ app }) => {
  await app.keyboard.press('ControlOrMeta+k')
  await expect(app.getByRole('dialog', { name: 'Search' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(app.getByRole('dialog', { name: 'Search' })).toHaveCount(0)
})
