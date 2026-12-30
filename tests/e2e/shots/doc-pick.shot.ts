import { mkdirSync } from 'node:fs'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: a diagram changed from its drawing, and a callout's kind from its menu. SHOTS=1 npx playwright test doc-pick */
const OUT = 'build/test-results/doc-pick'

test('diagram and callout kind', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  mkdirSync(OUT, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`)
  await page.getByRole('link', { name: 'How Relay works' }).first().click()
  await page.locator('.ProseMirror').waitFor()
  const body = () => page.evaluate(() => new Promise<string>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result.find((d: any) => d.title === 'How Relay works').body) } }))


  const kind = page.locator('.ed-callout-kind .ed-pick-btn').first()
  await kind.scrollIntoViewIfNeeded(); await kind.click(); await page.waitForTimeout(200)
  await page.screenshot({ path: `${OUT}/callout-menu.png` })
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter')
  await page.waitForTimeout(1800)
  console.log('callout now:', /> \[!(\w+)\]/.exec(await body())?.[1])
  await page.screenshot({ path: `${OUT}/callout-after.png` })
})
