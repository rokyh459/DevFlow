import { type Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** Labels that run over the arrow of their own box, or out of it. */
const overlaps = (app: Page) => app.evaluate(() => [...document.querySelectorAll<HTMLElement>('.win .field')].filter(f => f.offsetWidth).flatMap(f => {
  const box = f.getBoundingClientRect(), label = f.querySelector('.field-label')?.getBoundingClientRect()
  const arrow = f.querySelector('.dropdown-trigger > svg:last-child')?.getBoundingClientRect()
  return label && (label.right > box.right || (arrow && label.right > arrow.left)) ? [f.innerText] : []
}))

test('a label too long for its box fades out inside it, before the arrow', async ({ app }) => {
  await app.keyboard.press('c')
  await app.keyboard.press('t')
  await expect(app.getByRole('dialog', { name: 'New task' })).toBeVisible()
  const changed = await app.evaluate(() => {
    const all = [...document.querySelectorAll('.win .field:has(> .dropdown-trigger) .field-label')]
    for (const l of all) l.firstChild!.textContent = 'A label that is much longer than the box it belongs to could ever be, at any width'
    return all.length
  })
  expect(changed).toBeGreaterThan(0)
  await app.waitForTimeout(400)
  expect(await overlaps(app)).toEqual([])
})
