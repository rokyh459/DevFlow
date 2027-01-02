import { expect, test } from '../support/fixtures'
import type { Page } from '@playwright/test'
import { fillIn, shot, start } from '../support/money'

/** Searches the open list for one that isn't there, and makes it. */
async function make(app: Page, name: string) {
  await app.keyboard.type(name)
  await expect(app.getByRole('option')).toHaveText(['New category…'])
  await app.keyboard.press('Enter')
  const form = app.getByRole('dialog', { name: 'New category' })
  await expect(form.getByRole('textbox', { name: /^Name/ })).toHaveValue(name)
  await form.getByRole('button', { name: 'Add category' }).click()
  await expect(form).toHaveCount(0)
}

test('a category that is missing is made where one is chosen, and is chosen then', async ({ app }) => {
  await start(app)
  const line = app.getByRole('form', { name: 'Add a transaction' }), inLine = line.getByRole('combobox', { name: 'Category' })
  await inLine.click()
  await expect(app.getByRole('option', { name: 'New category…' })).toBeInViewport()
  await shot(app, 'category-new')
  await make(app, 'Gym')
  await expect(inLine).toHaveText('Gym')

  await line.getByRole('button', { name: 'More options' }).click()
  const form = app.getByRole('dialog', { name: 'New expense' }), inForm = form.getByRole('combobox', { name: 'Category', exact: true })
  await expect(inForm).toHaveText('Gym')
  await inForm.click()
  await make(app, 'Books')
  await expect(inForm).toHaveText('Books')
  await form.getByRole('textbox', { name: /^Amount/ }).fill('10')
  await form.getByRole('button', { name: 'More', exact: true }).click()
  await form.getByRole('button', { name: 'Split over categories' }).click()
  await form.getByRole('combobox', { name: 'Category 2' }).click()
  await make(app, 'Pens')
  await expect(form.getByRole('combobox', { name: 'Category 2' })).toHaveText('Pens')
  await expect(form.getByRole('combobox', { name: 'Category 1' })).toHaveText('Books')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(form).toHaveCount(0)

  for (const [button, title, name] of [['Add a bill or income', 'New bill or income', 'Rent out'], ['Set a limit', 'Limit', 'Pets']]) {
    await app.getByRole('button', { name: button }).click()
    const line = app.getByRole('dialog', { name: title }), field = line.getByRole('combobox', { name: 'Category' })
    await field.click()
    await make(app, name)
    await expect(field).toHaveText(name)
    await line.getByRole('button', { name: 'Cancel' }).click()
    await expect(line).toHaveCount(0)
  }
})

/** Labels that run over the arrow of their own box, or out of it. */
const overlaps = (app: Page) => app.evaluate(() => [...document.querySelectorAll<HTMLElement>('.win-form .field')].flatMap(f => {
  const box = f.getBoundingClientRect(), label = f.querySelector('.field-label')?.getBoundingClientRect()
  const arrow = f.querySelector('.dropdown-trigger > svg:last-child')?.getBoundingClientRect()
  return label && (label.right > box.right || (arrow && label.right > arrow.left)) ? [f.innerText] : []
}))

test('no label of a form runs over an arrow or the next field', async ({ app }) => {
  await start(app)
  for (const width of [1280, 390]) {
    await app.setViewportSize({ width, height: 844 })
    for (const [button, title] of [['Add a loan', 'New loan'], ['Add a goal', 'New goal'], ['Add a bill or income', 'New bill or income'], ['Set a limit', 'Limit'], ['More options', 'New expense'],
      ['Change how much you have', 'How much do you have now?']]) {
      await app.getByRole('button', { name: button }).click()
      const form = app.getByRole('dialog', { name: title })
      await expect(form).toBeVisible()
      await app.waitForTimeout(400)
      expect(await overlaps(app), `${title} at ${width}`).toEqual([])
      await shot(app, `form-${title.replace(/\W+/g, '-')}-${width}`)
      await form.getByRole('button', { name: 'Cancel' }).click()
      await expect(form).toHaveCount(0)
    }
  }
})

test('a label far too long for its box fades out inside it', async ({ app }) => {
  await start(app)
  await app.getByRole('button', { name: 'Add a bill or income' }).click()
  await expect(app.getByRole('dialog', { name: 'New bill or income' })).toBeVisible()
  await app.evaluate(() => document.querySelectorAll('.win-form .field-label').forEach(l => {
    l.firstChild!.textContent = 'A label that is much longer than the box it belongs to could ever be, at any width'
  }))
  await app.waitForTimeout(400)
  expect(await overlaps(app)).toEqual([])
  await shot(app, 'label-long')
})

test('the lists beside each other are as tall as each other', async ({ app }) => {
  await start(app)
  for (const name of ['Rent', 'Internet', 'Gym']) await fillIn(app, 'Add a bill or income', 'New bill or income', [[/^Name/, name], [/^Amount/, '100']])
  await fillIn(app, 'Add a goal', 'New goal', [[/^Name/, 'Laptop'], [/^Amount/, '100']])
  const box = async (name: string) => (await app.getByRole('region', { name, exact: true }).boundingBox())!
  for (const [left, right] of [['Transactions', 'Every month'], ['Categories', 'Savings'], ['Savings', 'Loans']]) {
    const a = await box(left), b = await box(right)
    expect([a.y, a.height]).toEqual([b.y, b.height])
    expect(a.x).toBeLessThan(b.x)
  }
})
