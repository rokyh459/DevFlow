import { mkdirSync, writeFileSync } from 'node:fs'
import { test } from './fixtures'
import { FakeGoogle } from './fakeGoogle'
import { seed } from './seed'

/**
 * Not a test: the screens the website shows (site/public/images), with every service connected so the sidebar is
 * full, at twice the pixels. SHOTS=1 OUT=<dir> npx playwright test site; then convert them to WebP for the site.
 */
const OUT = process.env.OUT ?? 'test-results/site'

test('site screens', async ({ blank: page, github, extensionId, context }) => {
  test.setTimeout(300_000)
  mkdirSync(OUT, { recursive: true })
  const { signIn } = await import('./fixtures')
  const { relay, retry } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await new FakeGoogle().connect(context, page)

  // 16:10, as the site shows them, at twice the pixels.
  const [width, height] = (process.env.SIZE ?? '1600x1000').split('x').map(Number)
  await page.setViewportSize({ width, height })
  const cdp = await context.newCDPSession(page)
  const sharp = () => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
  // Straight from Chrome: Playwright's own screenshot would take it at its idea of the pixel ratio, 1.
  const shoot = async (path: string) => writeFileSync(path, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  const docs = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } }))
  const doc = docs.find(d => d.title === 'How Relay works').id
  const p = `projects/${relay.id}`
  const screens: [string, string][] = [
    ['roadmap', `${p}/roadmap`], ['overview', p], ['tasks', `${p}/tasks`], ['task', `${p}/tasks?task=${retry.id}`], ['doc', `${p}/docs/${doc}`], ['github', `${p}/github?pr=3`], ['home', 'home'],
  ]
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await page.reload()
    await sharp()
    await page.waitForTimeout(900)
    // GitHub's thirteen pages would run the sidebar off the screen: its group folds to its heading.
    const github = page.locator('.nav-label', { hasText: /^GitHub$/ }).first()
    if (await github.getAttribute('aria-expanded') === 'true') await github.click()
    for (const [name, path] of screens) {
      // A fresh load for each, so a window one screen opened doesn't stay over the next.
      await page.evaluate(h => { location.hash = `#/${h}` }, path)
      await page.reload()
      await sharp()
      await page.waitForTimeout(1400)
      await shoot(`${OUT}/${name}-${theme}.png`)
      if (name === 'roadmap') {
        await page.getByRole('button', { name: 'Timeline' }).first().click()
        await page.waitForTimeout(600)
        await shoot(`${OUT}/timeline-${theme}.png`)
        await page.getByRole('button', { name: 'List' }).first().click()
      }
    }
  }
})
