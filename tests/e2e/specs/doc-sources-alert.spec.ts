import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'

test('a small alert says on any page that a file changed, once, and opens the change', async ({ page, home }) => {
  const file = join(home, 'code/shop/plan.md')
  writeFileSync(file, 'one\n')
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  await page.getByRole('button', { name: 'Listen to files and folders' }).first().click()
  const picker = page.getByRole('dialog', { name: 'From this computer' })
  await picker.getByLabel('File or folder', { exact: true }).fill(file)
  await picker.getByRole('button', { name: 'Add plan.md' }).click()
  await expect(picker).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/settings/docs' })

  const alert = page.locator('.toast', { hasText: 'plan.md: Changed on this computer' })
  writeFileSync(file, 'two\n')
  await expect(alert).toBeVisible({ timeout: 20_000 })
  await shot(page, 'alert')
  await expect(alert).toHaveCount(0, { timeout: 15_000 })
  // Looked at again meanwhile: the same change isn't told twice.
  await page.waitForTimeout(7_000)
  await expect(alert).toHaveCount(0)

  writeFileSync(file, 'three\n')
  await alert.getByRole('button', { name: 'Review' }).click({ timeout: 20_000 })
  const review = page.getByRole('dialog', { name: 'Changes to “plan”' })
  await expect(review).toContainText('three')
  await review.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(review).toHaveCount(0)
})
