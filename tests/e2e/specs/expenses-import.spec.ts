import { readFile } from 'node:fs/promises'
import { expect, test } from '../support/fixtures'
import { says, shot, start } from '../support/money'

const today = new Date().toLocaleDateString('sv')
const FILE = `Date,Description,Amount\n${today},Corner shop,-12.50\n${today},Salary,2000\n${today},Bus,-3\nTotal,,`

test('a bank’s file is looked over, added, known the second time, and downloaded again', async ({ app }) => {
  await start(app)
  const more = async (name: string) => { await app.locator('.page-head').getByRole('button', { name: 'More', exact: true }).click(); await app.getByRole('menuitem', { name }).click() }
  const open = async () => {
    await more('Import a bank file')
    await app.getByLabel('CSV file').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) })
  }
  await open()
  const form = app.getByRole('dialog', { name: 'Import transactions' })
  await expect(form.getByRole('status')).toContainText('3 transactions, 1 line without a date or amount (5)')
  await shot(app, 'import')
  await form.getByRole('checkbox', { name: /^Bus/ }).uncheck()
  await form.getByRole('button', { name: 'Add 2 transactions' }).click()
  await expect(app.getByTestId('money-row').filter({ hasText: 'Salary' })).toBeVisible()
  await open()
  await expect(form.getByRole('status')).toContainText('2 already here')
  await expect(form.getByRole('button', { name: 'Add 1 transaction', exact: true })).toBeEnabled()
  await form.getByRole('button', { name: 'Cancel' }).click()
  await says(app, '$1,987.50', '$1,987.50', 'Earned $2,000− Spent $12.50')

  const file = app.waitForEvent('download')
  await more('Download as CSV')
  const text = await readFile((await (await file).path())!, 'utf8')
  expect(text).toContain('Date,Description,Amount,Currency,Category,Account,Note')
  expect(text).toContain(`${today},Salary,2000,USD,`)
  expect(text).toMatch(/Corner shop,'?-12\.5,USD,/)
})
