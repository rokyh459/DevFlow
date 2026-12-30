import { mkdirSync } from 'node:fs'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: Home and a project's Overview, whole pages, for looking at. SHOTS=1 OUT=<dir> npx playwright test overview.shot.ts; PALETTE, THEME and WIDTHS=1880,… choose. */
const OUT = process.env.OUT ?? 'build/test-results/overview'

test('home and overview', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  mkdirSync(OUT, { recursive: true })
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await page.evaluate(([p, t]) => { localStorage.setItem('devflow-palette', p); localStorage.setItem('devflow-theme', t) }, [process.env.PALETTE ?? 'onyx', process.env.THEME ?? 'dark'])
  for (const width of (process.env.WIDTHS ?? '1880,1280,390').split(',').map(Number)) {
    await page.setViewportSize({ width, height: 1000 })
    await page.reload()
    for (const [name, path] of [['home', 'home'], ['overview', `projects/${relay.id}`]]) {
      await page.evaluate(h => { location.hash = `#/${h}` }, path)
      await page.waitForTimeout(1200)
      // The page scrolls inside the stage: a window as tall as what is in it shows all of it.
      const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].map(e => e.scrollHeight)))
      await page.setViewportSize({ width, height: Math.min(4000, tall + 40) })
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${OUT}/${name}-${width}.png` })
      await page.setViewportSize({ width, height: 1000 })
    }
  }
})
