import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const shot = async (app: Page, name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/trash-${name}.png`, animations: 'disabled' }) }

/** Tasks that were moved to Trash. */
async function trashed(app: Page, ...titles: string[]) {
  await app.evaluate(() => { location.hash = '#/inbox' })
  const line = app.getByLabel(/^Write down anything/)
  for (const t of titles) { await line.fill(t); await line.press('Enter'); await expect(line).toHaveValue('') }
  for (const t of titles) {
    const row = app.getByTestId('task-row').filter({ hasText: t })
    await row.getByRole('button', { name: /Actions|More/ }).last().click()
    await app.getByRole('menuitem', { name: 'Move to Trash' }).click()
    await expect(row).toHaveCount(0)
  }
}

test('Settings has Trash: things are restored and deleted there, and kept as long as chosen', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 860 })
  await trashed(app, 'Old plan', 'Old idea', 'Old list')
  await app.evaluate(() => { location.hash = '#/settings/trash' })
  const panel = app.locator('#settings-trash'), rows = panel.locator('.row')
  await expect(rows).toHaveCount(3)
  await shot(app, 'light')
  await app.emulateMedia({ colorScheme: 'dark' }); await shot(app, 'dark'); await app.emulateMedia({ colorScheme: 'light' })

  await rows.filter({ hasText: 'Old plan' }).getByRole('button', { name: 'Restore' }).click()
  await expect(rows).toHaveCount(2)
  await rows.first().locator('.dt-pick input').check()
  await expect(app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Delete forever…' })).toBeVisible()
  await shot(app, 'ticked')
  await app.getByRole('button', { name: 'Clear selection' }).click()

  const keep = panel.getByRole('combobox', { name: 'Keep deleted things' })
  await keep.click()
  await app.getByRole('option', { name: 'For 30 days' }).click()
  await expect(keep).toContainText('For 30 days')
  await app.reload()
  await expect(keep).toContainText('For 30 days')
  await panel.getByRole('button', { name: 'Reset Keep deleted things' }).click()
  await expect(keep).toContainText('Until emptied')

  await panel.getByRole('button', { name: 'Empty Trash' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click()
  await expect(panel.getByText('Trash is empty')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Empty Trash' })).toHaveCount(0)
  await shot(app, 'empty')
})

test('Trash in Settings has room on a narrow screen', async ({ app }) => {
  await trashed(app, 'A task with a name that is a good deal longer than a narrow screen has room for')
  await app.setViewportSize({ width: 390, height: 844 })
  await app.evaluate(() => { location.hash = '#/settings/trash' })
  await expect(app.locator('#settings-trash').getByRole('button', { name: 'Restore' })).toBeInViewport({ ratio: 1 })
  await shot(app, '390')
})
