import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'

test('the folder says which .env keys are missing, never their values', async ({ page, home }) => {
  const at = join(home, 'code/plain')
  writeFileSync(join(at, '.env.example'), 'DATABASE_URL=\nMAIL_KEY=\nPORT=3000\n'); writeFileSync(join(at, '.env'), 'PORT=hush1\nOLD_FLAG=hush2\n')
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await page.getByRole('button', { name: 'Choose folder' }).click()
  const picker = page.getByRole('dialog', { name: 'Folder of Shop' })
  await picker.getByRole('button', { name: /^code/ }).click(); await picker.getByRole('button', { name: /^plain/ }).click()
  await picker.getByRole('button', { name: 'Link plain' }).click()
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: /^\.env/ }).click()
  await expect(page.getByRole('region', { name: 'Missing from .env' }).getByRole('listitem')).toHaveText(['DATABASE_URL', 'MAIL_KEY'])
  await expect(page.getByRole('region', { name: 'Not in .env.example' }).getByRole('listitem')).toHaveText(['OLD_FLAG'])
  await expect(page.locator('.folder-page')).not.toContainText('hush')
  await shot(page, 'env')
  // Many of them go by what they start with, in columns whose tops line up.
  writeFileSync(join(at, '.env.example'), ['APP', 'DB', 'LOG', 'MAIL', 'REDIS', 'AWS'].flatMap(g => [1, 2, 3].map(n => `${g}_KEY_${n}=\n`)).join('') + 'PORT=\n')
  await page.evaluate(() => dispatchEvent(new Event('focus')))
  await expect(page.getByRole('list', { name: 'MAIL' }).getByRole('listitem')).toHaveText(['MAIL_KEY_1', 'MAIL_KEY_2', 'MAIL_KEY_3'])
  const tops = await page.locator('.env-groups').first().evaluate(el => {
    const by = new Map<number, number>()
    for (const h of el.querySelectorAll('h5')) { const r = h.getBoundingClientRect(), x = Math.round(r.x); by.set(x, Math.min(by.get(x) ?? Infinity, Math.round(r.y))) }
    return [...by.values()]
  })
  expect(tops.length).toBeGreaterThan(1); expect(new Set(tops).size).toBe(1)
  writeFileSync(join(at, '.env.example'), 'DATABASE_URL=\nMAIL_KEY=\nPORT=3000\n')
  // Mended in an editor: read again on coming back.
  writeFileSync(join(at, '.env'), 'DATABASE_URL=a\nMAIL_KEY=b\nPORT=c\n')
  await page.evaluate(() => dispatchEvent(new Event('focus')))
  await expect(page.getByText('Complete', { exact: true })).toBeVisible()
})
