import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** With OUT=<dir> it also leaves pictures, in both themes and at both sizes. */
const OUT = process.env.OUT
async function shoot(page: Page, name: string) {
  if (!OUT) return
  mkdirSync(OUT, { recursive: true })
  for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(450)
    await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png` })
  }
  await page.setViewportSize({ width: 1280, height: 800 })
}
const svg = (w: number, h: number) => ({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2}" fill="orange"/></svg>`) })
const pick = (page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) => page.locator('.logo-field input[type="file"]').setInputFiles(file)

test('a project gets a logo when it is made, another one later, and its key back without one', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/projects' })
  await app.keyboard.press('c'); await app.keyboard.press('p')
  const made = app.getByRole('dialog', { name: 'New project' })
  await made.getByText('No repo yet').click()
  await made.getByLabel('Name').first().fill('Rocket')
  await expect(made.locator('.logo-field .project-mark')).toHaveText('ROC')
  await pick(app, svg(300, 100))
  await expect(made.locator('.logo-field img')).toBeVisible()
  await shoot(app, 'new')
  await made.getByRole('button', { name: 'Create project' }).click()
  const title = app.locator('.page .project-mark.m img'), side = app.getByRole('link', { name: 'Rocket', exact: true }).first().locator('.project-mark')
  await expect(title).toBeVisible()
  await expect(side.locator('img')).toBeVisible()
  const first = await title.getAttribute('src')
  expect(first).toMatch(/^data:image\/webp;base64,/); expect(first!.length).toBeLessThan(20_000)

  await app.getByRole('button', { name: 'Project actions' }).click()
  await app.getByRole('menuitem', { name: 'Edit project…' }).click()
  const edit = app.getByRole('dialog', { name: 'Edit project' })
  // What isn't a picture is refused, and the logo stays.
  await pick(app, { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(edit.getByRole('alert')).toContainText('Not a picture')
  await expect(edit.locator('.logo-field img')).toHaveAttribute('src', first!)
  await pick(app, svg(80, 80))
  await expect(edit.getByRole('alert')).toHaveCount(0)
  await expect(edit.locator('.logo-field img')).not.toHaveAttribute('src', first!)
  await shoot(app, 'edit')
  // The logo stands beside the name, and the colours beside their label.
  const apart = (one: string, other: string) => edit.evaluate((e, parts) => {
    const [a, b] = parts.map(p => { const r = e.querySelector(p)!.getBoundingClientRect(); return r.top + r.height / 2 })
    return Math.abs(a - b)
  }, [one, other])
  await expect.poll(() => apart('.logo-pick', '.form-lead .control')).toBeLessThan(2)
  await expect.poll(() => apart('.field:has(> .color-field) .field-label', '.swatch.custom')).toBeLessThan(2)
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(edit).toHaveCount(0)
  await expect(title).not.toHaveAttribute('src', first!)
  await shoot(app, 'page')
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect(side.locator('img')).toBeVisible()

  await app.getByRole('button', { name: 'Project actions' }).click()
  await app.getByRole('menuitem', { name: 'Edit project…' }).click()
  await edit.getByRole('button', { name: 'Remove' }).click()
  await expect(edit.getByRole('button', { name: 'Choose picture' })).toBeFocused()
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(side).toHaveText('ROC')
})

test('the form of a new project has the logo, name and key in one row, and a repo field only when there is a repo', async ({ app }) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const made = app.getByRole('dialog', { name: 'New project' }), repo = made.locator('.where-repo')
  await expect(repo).toBeVisible()
  await shoot(app, 'form-existing')
  await made.getByRole('radio', { name: 'A new repo' }).check()
  await expect(repo).toContainText('your-project')
  await shoot(app, 'form-new')
  await made.getByRole('radio', { name: 'No repo yet' }).check()
  await expect.poll(() => made.locator('.where-code .fold').evaluate(e => e.getBoundingClientRect().height)).toBe(0)
  await shoot(app, 'form-none')

  // Measured together: the window may still be moving.
  const offLine = () => made.locator('.project-identity').evaluate(row => {
    const middles = ['.logo-pick', '.control'].map(part => { const b = row.querySelector(part)!.getBoundingClientRect(); return b.top + b.height / 2 })
    return Math.abs(middles[0] - middles[1])
  })
  await expect.poll(offLine).toBeLessThan(2)

  // What isn't a picture is said under the row; a picture can be taken away again.
  await pick(app, { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(made.getByRole('alert')).toContainText('Not a picture')
  await shoot(app, 'form-error')
  await pick(app, svg(80, 80))
  await expect(made.getByRole('alert')).toHaveCount(0)
  await made.getByRole('button', { name: 'Remove picture' }).click()
  await expect(made.locator('.logo-field img')).toHaveCount(0)
  await expect(made.getByRole('button', { name: 'Choose picture' })).toBeFocused()
})
