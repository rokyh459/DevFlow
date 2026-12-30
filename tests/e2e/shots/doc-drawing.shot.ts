import { mkdirSync } from 'node:fs'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: a text diagram turned into a drawing, and drawings made and changed in the page. SHOTS=1 npx playwright test doc-drawing */
const OUT = 'build/test-results/doc-drawing'

test('drawings', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  page.on('pageerror', e => console.log('PAGE ERROR', e.message))
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)) })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`)
  await page.getByRole('link', { name: 'How Relay works' }).first().click()
  const text = page.locator('.ProseMirror')
  await text.waitFor()
  const body = () => page.evaluate(() => new Promise<string>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result.find((d: any) => d.title === 'How Relay works').body) } }))
  const mermaid = async () => { await page.waitForTimeout(1600); return body() }
  const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}.png` })
  const centre = async (l: ReturnType<typeof page.locator>) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height } }

  const board = page.locator('.drawing-board'), canvas = board.locator('canvas.interactive')
  // A diagram kept as text becomes a drawing on a click, and opens.
  await page.locator('.ed-diagram').first().scrollIntoViewIfNeeded(); await page.locator('.ed-diagram').first().hover(); await page.waitForTimeout(200); await shot('1-text')
  await page.locator('.ed-diagram').first().click()
  await canvas.waitFor({ timeout: 20000 }); await page.waitForTimeout(1000); await shot('2-opened')
  console.log('text left:', /```mermaid/.test(await mermaid()))
  await board.getByRole('button', { name: 'Tidy up' }).click(); await page.waitForTimeout(800); await shot('3-tidied')
  await board.getByRole('button', { name: 'Done' }).click(); await board.waitFor({ state: 'detached' })
  await page.waitForTimeout(500); await shot('4-closed')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await page.waitForTimeout(300); await shot('5-dark')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  // A new drawing, in the page.
  await text.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type('/diagram'); await page.waitForTimeout(200)
  await page.locator('.ed-slash [role=option]', { hasText: 'Diagram' }).first().click()
  await canvas.waitFor({ timeout: 20000 }); await page.waitForTimeout(800)
  await board.scrollIntoViewIfNeeded(); await shot('7-board')
  const draw = async (dx: number, dy: number) => {
    await board.locator('label[title^="Rectangle"]').click()
    const c = await centre(canvas)
    await page.mouse.move(c.x + dx, c.y + dy); await page.mouse.down(); await page.mouse.move(c.x + dx + 140, c.y + dy + 80, { steps: 8 }); await page.mouse.up()
  }
  await draw(-60, -60); await page.waitForTimeout(2500); await shot('8-drawn')
  console.log('saved by itself:', await board.locator('[role=status]').first().textContent(), /file:/.test(await body()))
  await board.getByRole('button', { name: 'Full screen' }).click(); await page.waitForTimeout(700)
  await draw(160, 60); await page.waitForTimeout(600); await shot('9-full')
  await page.getByRole('button', { name: 'Back to the page' }).click(); await page.waitForTimeout(500); await shot('10-back')
  await page.mouse.move(700, 600); await page.mouse.wheel(0, 60); await page.waitForTimeout(200)
  await page.locator('.ed-header textarea, .reader-main h1, .ed-prose h2').first().click()
  await board.waitFor({ state: 'detached', timeout: 10000 })
  const picture = page.locator('img.drawing').last()
  await picture.scrollIntoViewIfNeeded(); await picture.hover(); await page.waitForTimeout(300); await shot('11-at-rest')
  await picture.click(); await canvas.waitFor({ timeout: 10000 }); await page.waitForTimeout(800); await shot('12-clicked')
  await board.getByRole('button', { name: 'Done' }).click(); await board.waitFor({ state: 'detached' })
  console.log('drawings after reopening:', await page.locator('img.drawing').count())
  await page.reload(); await text.waitFor(); await page.waitForTimeout(1500)
  console.log('after reload:', await page.locator('img.drawing').count())
})
