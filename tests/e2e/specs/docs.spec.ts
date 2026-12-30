import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** Docs written in place, and the drawings in them. */

const readDocs = (page: Page) => page.evaluate(() => new Promise<{ id: string; title: string; format: string; body: string; deletedAt: string | null }[]>(ok => {
  const r = indexedDB.open('devflow-v3')
  r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } }
}))
const body = async (page: Page) => (await readDocs(page)).find(d => d.format === 'md')!.body
const drawings = async (page: Page) => (await readDocs(page)).filter(d => d.format === 'file' && !d.deletedAt)

/** A project with one doc, opened, its text emptied. */
async function newDoc(app: Page) {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Docs')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /Docs/ }).click()
  await app.getByRole('button', { name: 'Create doc' }).click()
  const text = app.locator('.ProseMirror')
  await text.waitFor()
  return text
}
async function newDrawing(app: Page) {
  await app.locator('.ProseMirror').press('Control+End')
  await app.keyboard.press('Enter')
  await app.keyboard.type('/diagram')
  await app.locator('.ed-slash [role=option]', { hasText: 'Diagram' }).first().click()
  await app.locator('.drawing-board canvas.interactive').waitFor({ timeout: 20_000 })
  await expect(app.locator('.drawing-loading')).toHaveCount(0)
}
async function drawBox(app: Page, dx = -60, dy = -60) {
  const board = app.locator('.drawing-board')
  await board.scrollIntoViewIfNeeded()
  await board.locator('label[title^="Rectangle"]').click()
  const b = (await board.locator('canvas.interactive').boundingBox())!, x = b.x + b.width / 2 + dx, y = b.y + b.height / 2 + dy
  await app.mouse.move(x, y); await app.mouse.down(); await app.mouse.move(x + 140, y + 80, { steps: 8 }); await app.mouse.up()
}

test('a drawing in a project’s only doc stays open while it is drawn, and stays in the doc', async ({ app }) => {
  await newDoc(app)
  await newDrawing(app)
  await app.locator('.drawing-board').evaluate(e => { (e as HTMLElement).dataset.same = '1' })
  await drawBox(app)
  await expect.poll(() => drawings(app).then(d => d.length)).toBe(1)
  await expect.poll(() => body(app)).toMatch(/!\[\]\(file:/)
  await expect(app.locator('.drawing-board[data-same]')).toBeVisible() // the very same board
  await drawBox(app, 120, 60)
  await app.locator('.drawing-board').getByRole('button', { name: 'Done' }).click()
  await expect(app.locator('img.drawing')).toBeVisible()
  await app.reload()
  await expect(app.locator('img.drawing')).toBeVisible()
  expect(await drawings(app)).toHaveLength(1)
  // It belongs to the doc: there is no second doc beside it.
  await expect(app.locator('.doc-side-list a')).toHaveCount(0)
})

test('a new drawing stays when the doc is changed somewhere else', async ({ app, context }) => {
  await newDoc(app)
  const other = await context.newPage()
  await other.goto(app.url())
  await other.locator('.ProseMirror').waitFor()
  await newDrawing(app)
  await app.waitForTimeout(1500) // what was typed before it is saved
  await other.locator('.ProseMirror').press('Control+Home')
  await other.keyboard.press('ArrowDown') // the section's heading has to stay
  await other.keyboard.type('From the other window. ')
  await expect(app.locator('.ProseMirror')).toContainText('From the other window.')
  await expect(app.locator('.drawing-board')).toBeVisible()
  await drawBox(app)
  await expect.poll(() => body(app)).toMatch(/!\[\]\(file:/)
  expect(await body(app)).toContain('From the other window.')
  // And again, with the drawing in the text now.
  await other.keyboard.type('Twice. ')
  await expect(app.locator('.ProseMirror')).toContainText('Twice.')
  await expect(app.locator('.drawing-board')).toBeVisible()
})

test('a drawing left at once, before it is saved, is in the doc', async ({ app }) => {
  await newDoc(app)
  const url = app.url()
  await newDrawing(app)
  await drawBox(app)
  await app.evaluate(() => { location.hash = '#/home' })
  await app.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  await expect.poll(() => drawings(app).then(d => d.length)).toBe(1)
  await expect.poll(() => body(app)).toMatch(/!\[\]\(file:/)
  await app.goto(url)
  await expect(app.locator('img.drawing')).toBeVisible()
})

test('a doc that begins with a list, and one emptied under the pointer, can still be written', async ({ app }) => {
  const text = await newDoc(app)
  const last = text.locator('> *').last()
  await last.scrollIntoViewIfNeeded()
  await last.hover()
  await expect(app.locator('.ed-handle')).toBeVisible()
  await text.press('Control+a')
  await app.keyboard.press('Backspace')
  await expect(text).toBeVisible()
  await app.keyboard.type('- one')
  await app.keyboard.press('Enter')
  await app.keyboard.type('two')
  await expect(text.locator('li')).toHaveText(['one', 'two'])
  // Two spaces stay two, and a diagram or a live block inside keeps its own layout.
  await expect(text).toHaveCSS('white-space-collapse', 'break-spaces')
})

test('a drawing is light on dark in the dark theme, also by itself', async ({ app }) => {
  await newDoc(app)
  await newDrawing(app)
  await drawBox(app)
  await app.locator('.drawing-board').getByRole('button', { name: 'Done' }).click()
  await expect(app.locator('img.drawing')).toBeVisible()
  const [file] = await drawings(app)
  await app.evaluate(id => { document.documentElement.dataset.theme = 'dark'; location.hash = location.hash.replace(/[^/]+$/, id) }, file.id)
  const alone = app.locator('.img-stage img')
  await expect(alone).toBeVisible()
  await expect(alone).toHaveCSS('filter', /invert/)
  await app.screenshot({ path: 'build/test-results/drawing-alone-dark.png' })
})

test('a doc written here shows where it is kept, in the list and on its page', async ({ app }) => {
  await newDoc(app)
  const kept = { name: 'Kept in the GitHub backup' }
  await expect(app.getByRole('img', kept).first()).toBeVisible()
  await app.goBack()
  await expect(app.locator('.cell-open').first().getByRole('img', kept)).toBeVisible()
  if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/kept.png` })
})
