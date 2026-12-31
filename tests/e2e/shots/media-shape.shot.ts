import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: attached pictures and videos keep their shape. IN=<folder with tall/wide .webm/.png, tiny.png> OUT=<dir> SHOTS=1 npx playwright test media-shape */
const IN = process.env.IN ?? '.', OUT = process.env.OUT ?? 'build/test-results/media-shape'

test('media shape', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const docs = `chrome-extension://${extensionId}/index.html#/projects/${relay.id}/docs`
  await page.goto(docs)
  const names = ['tall.webm', 'wide.webm', 'tall.png', 'wide.png', 'tiny.png']
  await page.locator('input[type=file]').first().setInputFiles(names.map(n => `${IN}/${n}`))
  for (const name of names) {
    await page.goto(docs)
    await page.getByRole('link', { name: `Open ${name}` }).click({ timeout: 30_000 })
    const frame = page.locator('.mp-video[style], .img-stage[style]')
    await frame.waitFor()
    for (const [w, h] of [[1280, 800], [390, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(300) // the page's own entrance
      console.log(name, w, await frame.evaluate(el => {
        const m = el.querySelector('video, img') as HTMLVideoElement & HTMLImageElement, r = el.getBoundingClientRect(), i = m.getBoundingClientRect()
        return `frame ${Math.round(r.width)}x${Math.round(r.height)} (${(r.width / r.height).toFixed(2)}), file ${((m.videoWidth || m.naturalWidth) / (m.videoHeight || m.naturalHeight)).toFixed(2)}, inside ${i.height <= r.height + 1 && i.width <= r.width + 1}, bottom ${Math.round(r.bottom)}/${innerHeight}`
      }))
      await page.screenshot({ path: `${OUT}/${name.replace('.', '-')}-${w}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
})
