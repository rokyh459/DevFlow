import { mkdirSync } from 'node:fs'
import { test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: the doc editor in both themes, with its menus open, for looking at. SHOTS=1 OUT=<dir> npx playwright test doc-editor */
const OUT = process.env.OUT ?? 'build/test-results/doc-editor'

test('doc editor', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  const { signIn } = await import('../support/fixtures')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const docs = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } }))
  const md = docs.find(d => d.format === 'md')
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs/${md.id}`)
    await page.reload()
    const text = page.locator('.ProseMirror')
    await text.waitFor()
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${OUT}/doc-${theme}.png` })
    // The handle beside a block.
    const first = text.locator('> *').nth(1)
    await first.hover()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${OUT}/handle-${theme}.png` })
    // “/” on a new line.
    await text.locator('> p').first().click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/slash-${theme}.png` })
    await page.keyboard.type('call')
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${OUT}/slash-filtered-${theme}.png` })
    await page.keyboard.press('Enter')
    await page.keyboard.type('Watch the retries.')
    // Selected text gets its bar.
    await page.keyboard.down('Shift'); for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift')
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/bar-${theme}.png` })
    await page.waitForTimeout(1800)
    await page.screenshot({ path: `${OUT}/saved-${theme}.png` })
  }
  const after = await page.evaluate(id => new Promise<any>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').get(id); q.onsuccess = () => ok(q.result) } }), md.id)
  console.log('SAVED BODY:\n' + after.body)
})
