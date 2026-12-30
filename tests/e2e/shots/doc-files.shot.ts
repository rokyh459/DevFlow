import { mkdirSync } from 'node:fs'
import { expect, signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: files dropped into a doc and a note, the chip and its menu, the "/" File card. SHOTS=1 npx playwright test doc-files */
const OUT = process.env.OUT ?? 'build/test-results/doc-files'
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** Drops files on an element as a person would from their computer. */
async function drop(target: import('@playwright/test').Locator, files: { name: string; type: string; base64: string }[]) {
  const box = (await target.boundingBox())!
  await target.evaluate((el, { files, x, y }) => {
    const dt = new DataTransfer()
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.base64), c => c.charCodeAt(0))], f.name, { type: f.type }))
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, clientX: x, clientY: y }))
  }, { files, x: box.x + 20, y: box.y + box.height - 10 })
}

/** A picture big enough to see something on. */
const picture = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const c = Object.assign(document.createElement('canvas'), { width: 800, height: 400 }), g = c.getContext('2d')!
  g.fillStyle = '#7aa2f7'; g.fillRect(0, 0, 800, 400)
  return c.toDataURL('image/png').split(',')[1]
})

test('files in docs and notes', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  mkdirSync(OUT, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`)
  await page.getByRole('link', { name: 'How Relay works' }).first().click()
  const text = page.locator('.ProseMirror')
  await text.waitFor()

  // A PDF and a picture dropped in: a chip and a picture.
  const pdf = Buffer.from('%PDF-1.4\n% a small file\n').toString('base64')
  await drop(text, [{ name: 'Quarterly report.pdf', type: 'application/pdf', base64: pdf }, { name: 'Board.png', type: 'image/png', base64: await picture(page) }])
  const chip = page.locator('.ed-chip', { hasText: 'Quarterly report.pdf' })
  await chip.waitFor()
  await page.locator('.ed-figure img').last().waitFor()
  await chip.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${OUT}/doc-dropped.png` })

  // Where each is kept: on the chip, and on the picture at rest and pointed at, in both themes.
  await expect(chip.getByRole('img', { name: 'Kept in the GitHub backup' })).toBeVisible()
  const kept = page.locator('.ed-figure .ed-media-kept').last()
  await expect(kept).toBeVisible()
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.mouse.move(5, 5)
    await page.screenshot({ path: `${OUT}/kept-${theme}.png` })
  }
  await page.locator('.ed-figure img').last().hover()
  await expect(kept.getByText('GitHub backup')).toBeVisible()
  await page.screenshot({ path: `${OUT}/kept-hover.png` })

  // Its menu: open, download, move between stores and folders.
  await chip.getByRole('button', { name: /More for/ }).click()
  await page.getByRole('menu').waitFor()
  await page.screenshot({ path: `${OUT}/chip-menu.png` })
  await page.keyboard.press('Escape')

  // "/" File: the card that asks for one.
  await text.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('/file')
  await page.locator('.ed-slash [role=option]', { hasText: 'File' }).first().click()
  const card = page.locator('.ed-ask', { hasText: 'Add a file' })
  await card.waitFor()
  await card.scrollIntoViewIfNeeded()
  await card.screenshot({ path: `${OUT}/file-card.png` })
  await card.getByRole('button', { name: 'Remove this block' }).click()

  // Saved as Markdown links, and not listed among the docs.
  await page.waitForTimeout(2000)
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`)
  await page.getByRole('link', { name: 'How Relay works' }).first().waitFor()
  await expect(page.getByRole('link', { name: /Open Quarterly report/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Open Board/ })).toHaveCount(0)
  await page.screenshot({ path: `${OUT}/docs-list.png` })

  // The reader shows the chip.
  await page.getByRole('link', { name: 'How Relay works' }).first().click()
  await page.locator('.doc-host').first().waitFor()

  // A note: a picture and a file dropped in.
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/notes`)
  const note = page.locator('.note-rich .ProseMirror').first()
  await note.waitFor()
  await note.click()
  await page.keyboard.type('Whiteboard from today')
  await drop(note, [{ name: 'Whiteboard.png', type: 'image/png', base64: PNG }, { name: 'notes.zip', type: 'application/zip', base64: pdf }])
  await page.locator('.note-rich .ed-chip', { hasText: 'notes.zip' }).waitFor()
  await page.locator('.note-rich .ed-figure img').waitFor()
  await page.screenshot({ path: `${OUT}/note-editor.png` })
  await page.getByRole('button', { name: 'Add note' }).click()
  await page.locator('.note-thumb').first().waitFor()
  await page.screenshot({ path: `${OUT}/note-card.png` })

  expect(errors).toEqual([])
})
