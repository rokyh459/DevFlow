import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { shot, test } from '../support/local'

/** Changes in DevFlow go into the files by themselves, once that is turned on: as a default, or for one folder. */
test('files are updated by themselves only when that is chosen, apart from taking changes in', async ({ page, home }) => {
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  const at = join(home, 'code/shop/notes'), file = join(at, 'a.md')
  mkdirSync(at); writeFileSync(file, 'one\n')
  await page.getByRole('button', { name: 'Listen to files and folders' }).first().click()
  const picker = page.getByRole('dialog', { name: 'From this computer' })
  await picker.getByLabel('File or folder', { exact: true }).fill(at)
  await picker.getByRole('button', { name: 'Add notes' }).click()
  await expect(picker).toHaveCount(0)
  const docs = await page.evaluate(() => location.hash.replace(/\/docs\b.*/, '/docs')), go = (hash: string) => page.evaluate(h => { location.hash = h }, hash)

  await go('#/settings/docs')
  const write = page.getByRole('switch', { name: 'Update files automatically' }), take = page.getByRole('switch', { name: 'Apply changes automatically' })
  await expect(write).not.toBeChecked()
  await write.click()
  await expect(write).toBeChecked()
  await expect(take).not.toBeChecked()
  await shot(page, 'settings-write')
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' }).click()

  await go(docs)
  await page.getByRole('button', { name: 'More for notes' }).first().click()
  await page.getByRole('menuitem', { name: 'Source…' }).click()
  const details = page.getByRole('dialog', { name: 'Source of “notes”' }), own = details.getByRole('combobox', { name: 'What to do with a change in DevFlow' })
  await expect(own).toContainText('Default (automatic)')
  await expect(details.getByRole('combobox', { name: 'What to do with a change', exact: true })).toContainText('Default (ask me)')
  await shot(page, 'details-write')
  await own.click()
  await page.getByRole('option', { name: 'Ask me', exact: true }).click()
  await expect(own).toContainText('Ask me')
  await own.click()
  await page.getByRole('option', { name: 'Apply automatically', exact: true }).click()
  await expect(own).toContainText('Apply automatically')
  await details.getByRole('button', { name: 'Done' }).click()

  await page.getByRole('button', { name: 'Open notes' }).click()
  await page.getByRole('cell', { name: 'Open a', exact: true }).click()
  const text = page.locator('[contenteditable=true]').filter({ hasText: 'one' })
  await text.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' and more')
  await expect.poll(() => readFileSync(file, 'utf8'), { timeout: 60_000 }).toContain('one and more')
})
