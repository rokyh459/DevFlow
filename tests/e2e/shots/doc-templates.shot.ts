import { mkdirSync } from 'node:fs'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: a new doc of each template, as it opens. SHOTS=1 npx playwright test doc-templates */
const OUT = 'build/test-results/doc-templates'

test('doc templates', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  for (const t of ['plan', 'spec', 'architecture', 'decision', 'research', 'report']) {
    await page.goto(`chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`)
    await page.reload()
    await page.getByRole('button', { name: /^Template:/ }).click()
    await page.locator(`[data-template="${t}"]`).click()
    await page.getByRole('button', { name: 'Create doc' }).click()
    await page.locator('.ProseMirror').waitFor()
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${OUT}/${t}.png` })
    console.log(t, await page.locator('.doc-host').evaluate(() => document.title), await page.getByText(/Saving|Not saved|Couldn/).count())
  }
})
