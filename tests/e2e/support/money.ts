import { expect, type Page } from '@playwright/test'

export const shot = async (app: Page, name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/money-${name}.png`, animations: 'disabled' }) }
export const go = (app: Page, page: string) => app.evaluate(p => { location.hash = `#/${p}` }, page)
export const pick = async (app: Page, name: string, option: string | RegExp) => {
  await app.getByRole('combobox', { name, exact: true }).last().click()
  await app.getByRole('option', { name: option }).first().click()
}
/** Opens a form of Expenses, fills it in and saves it. `kind`: the choice at its top. */
export async function fillIn(app: Page, button: string, title: string | RegExp, fields: [RegExp, string][], kind?: string) {
  await app.getByRole('button', { name: button, exact: true }).click()
  const form = app.getByRole('dialog', { name: title })
  if (kind) await form.getByRole('button', { name: kind, exact: true }).click()
  for (const [name, value] of fields) await form.getByRole('textbox', { name }).first().fill(value)
  await form.getByRole('button', { name: /^(Add|Save)$/ }).last().click()
  await expect(form).toHaveCount(0)
}
/** Types into the line at the top of the page. */
export async function enter(app: Page, list: [amount: string, name: string, kind: 'Spent' | 'Earned'][]) {
  const add = app.getByRole('form', { name: 'Add a transaction' }), amount = add.getByRole('textbox', { name: 'Amount' })
  for (const [n, name, kind] of list) {
    await add.getByRole('button', { name: kind }).click()
    await amount.fill(n)
    await add.getByRole('textbox', { name: /What for|From/ }).fill(name)
    await amount.press('Enter')
    await expect(amount).toHaveValue('')
  }
}
/** The numbers at the top, checked against each other too: what is left is the line under it. */
export async function says(app: Page, left: string, have: string, sum: string) {
  await expect(app.getByTestId('left')).toHaveText(left)
  await expect(app.getByTestId('have')).toHaveText(have)
  await expect(app.getByTestId('sum')).toHaveText(sum)
}
/** Expenses for the first time, counted in dollars. */
export async function start(app: Page, have = '', currency = 'USD') {
  await go(app, 'expenses')
  await shot(app, 'start')
  await app.getByRole('combobox', { name: 'Main currency' }).click()
  await app.keyboard.type(currency)
  await app.getByRole('option', { name: new RegExp(`^${currency}`) }).click()
  await app.getByRole('textbox', { name: /^Money you have now/ }).fill(have)
  await app.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(app.getByRole('form', { name: 'Add a transaction' })).toBeVisible()
}
