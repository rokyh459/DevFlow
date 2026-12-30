import { expect, signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

test('on the roadmap a task that is done stays, under the open ones', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('navigation').getByRole('link', { name: 'Relay' }).first().click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Roadmap' }).click()
  const add = page.locator('.rm-item[data-expanded] .rm-now').first(), rows = add.getByTestId('task-row')
  for (const name of ['First one', 'Second one']) {
    await add.getByLabel(/Add a task/).fill(name)
    await page.keyboard.press('Enter')
    await expect(rows.filter({ hasText: name })).toHaveCount(1)
  }
  const first = rows.filter({ hasText: 'First one' }), second = rows.filter({ hasText: 'Second one' })
  await first.getByRole('checkbox').or(first.locator('.task-check')).first().click()
  await expect(first.getByTestId('done-at')).toBeVisible()
  const top = async (row: typeof first) => (await row.boundingBox())!.y
  await expect.poll(async () => await top(first) > await top(second)).toBe(true)
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/roadmap-done.png` })
})
