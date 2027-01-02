import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'
import { go, MASTER, setUp } from '../support/passwords'

test('a .env is imported, and written to the folder only where git ignores it', async ({ page, home }) => {
  test.setTimeout(90_000)
  const at = join(home, 'code/plain'), project = new URL(page.url()).hash.split('/')[2], window = (name: string) => page.getByRole('dialog', { name })
  execFileSync('git', ['init', '-q'], { cwd: at })
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Folder' }).click()
  await page.getByRole('button', { name: 'Choose folder' }).click()
  const picker = window('Folder of Shop')
  await picker.getByRole('button', { name: /^code/ }).click(); await picker.getByRole('button', { name: /^plain/ }).click()
  await picker.getByRole('button', { name: 'Link plain' }).click()
  await expect(picker).toBeHidden()

  await setUp(page)
  await go(page, `projects/${project}/deployments?env=development`)
  await page.getByRole('button', { name: '.env', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Import' }).click()
  await window('Import .env').getByLabel('Paste it').fill('STRIPE_SECRET_KEY=hush1\nMAIL_FROM="Shop <a@b.c>"\nPORT=3000')
  await window('Import .env').getByRole('button', { name: 'Next' }).click()
  await window('Import .env').getByText('PORT', { exact: true }).click()
  await shot(page, 'env-in')
  await window('Import .env').getByRole('button', { name: 'Import 2' }).click()
  await expect(page.getByTestId('key-row')).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'Stripe' }).getByTestId('key-row')).toContainText('STRIPE_SECRET_KEY')

  const out = async () => {
    await page.getByRole('button', { name: '.env', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Export' }).click()
    await window('Export .env').getByLabel('Master password').fill(MASTER)
    await window('Export .env').getByRole('button', { name: 'Go on' }).click()
    await expect(window('Export .env').getByLabel('Master password')).toHaveCount(0)
  }
  const write = window('Export .env').getByRole('button', { name: 'Write to the folder' })
  await out()
  await expect(window('Export .env').getByRole('alert')).toContainText('Git doesn’t ignore .env')
  await expect(write).toBeDisabled()
  await window('Export .env').getByRole('button', { name: 'Close' }).click()
  await expect(window('Export .env')).toHaveCount(0)
  expect(existsSync(join(at, '.env'))).toBe(false)

  writeFileSync(join(at, '.gitignore'), '.env\n'); writeFileSync(join(at, '.env'), '# mine\nOWN=1\nMAIL_FROM=old\n')
  await out()
  await expect(window('Export .env').getByText('STRIPE_SECRET_KEY')).toBeVisible()
  await expect(window('Export .env').locator('.pw-will')).toHaveText('AddsSTRIPE_SECRET_KEYReplacesMAIL_FROMKeeps1 other')
  await expect(window('Export .env')).not.toContainText('hush1')
  await shot(page, 'env-out')
  await write.click()
  await expect(page.getByText('Development is in .env')).toBeVisible()
  expect(readFileSync(join(at, '.env'), 'utf8')).toBe("# mine\nOWN=1\nMAIL_FROM='Shop <a@b.c>'\nSTRIPE_SECRET_KEY=hush1\n")
})
