import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from './fixtures'
import { shot, test } from './local'

test('the folder says which .env keys are missing, never their values', async ({ page, home }) => {
  const at = join(home, 'code/plain')
  writeFileSync(join(at, '.env.example'), 'DATABASE_URL=\nMAIL_KEY=\nPORT=3000\n'); writeFileSync(join(at, '.env'), 'PORT=hush1\nOLD_FLAG=hush2\n')
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await page.getByRole('button', { name: 'Choose folder' }).click()
  const picker = page.getByRole('dialog', { name: 'Folder of Shop' })
  await picker.getByRole('button', { name: /^code/ }).click(); await picker.getByRole('button', { name: /^plain/ }).click()
  await picker.getByRole('button', { name: 'Link plain' }).click()
  await page.getByRole('radio', { name: '.env' }).or(page.getByRole('button', { name: '.env', exact: true })).click()
  await expect(page.getByRole('region', { name: 'Missing from .env' }).getByRole('listitem')).toHaveText(['DATABASE_URL', 'MAIL_KEY'])
  await expect(page.getByRole('region', { name: 'Not in .env.example' }).getByRole('listitem')).toHaveText(['OLD_FLAG'])
  await expect(page.locator('.folder-page')).not.toContainText('hush')
  await shot(page, 'env')
  // Mended in an editor: read again on coming back.
  writeFileSync(join(at, '.env'), 'DATABASE_URL=a\nMAIL_KEY=b\nPORT=c\n')
  await page.evaluate(() => dispatchEvent(new Event('focus')))
  await expect(page.getByText('Complete', { exact: true })).toBeVisible()
})
