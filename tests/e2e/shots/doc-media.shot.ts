import { mkdirSync } from 'node:fs'
import { expect, signIn, test } from '../support/fixtures'
import { FakeGoogle } from '../support/fakeGoogle'
import { seed } from '../support/seed'

/** Not a test: the card a picture, video or embed block starts as, and picking from Drive. SHOTS=1 npx playwright test doc-media */
const OUT = process.env.OUT ?? 'build/test-results/doc-media'
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

test('media cards', async ({ blank: page, context, github, extensionId }) => {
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
  const add = async (name: string) => {
    await text.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.type(`/${name.toLowerCase()}`)
    await page.locator('.ed-slash [role=option]', { hasText: name }).first().click()
    const card = page.locator('.ed-ask').last()
    await card.scrollIntoViewIfNeeded()
    return card
  }
  const card = await add('Video')
  await card.screenshot({ path: `${OUT}/video-not-connected.png` })

  const google = new FakeGoogle()
  await google.connect(context, page)
  const at = '2026-01-01T00:00:00Z'
  for (const [i, n] of ['Launch screenshot.png', 'Team photo with a rather long name.png', 'Diagram.png'].entries())
    google.files.push({ id: `pic${i}`, name: n, mimeType: 'image/png', parents: ['root'], modifiedTime: at, ownedByMe: true, owners: [] } as never)
  await context.route(/files\/pic0\?alt=media/, async r => { await new Promise(ok => setTimeout(ok, 1200)); await r.fulfill({ status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(PNG, 'base64') }) })
  if (!await page.locator('.ed-ask').count()) await add('Video')
  const video = page.locator('.ed-ask').last()
  await video.getByText('Keep it in').waitFor()
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await video.screenshot({ path: `${OUT}/video-${theme}.png` })
  }
  await video.getByRole('button', { name: /^Keep it in/ }).click()
  await page.screenshot({ path: `${OUT}/keep-menu.png` })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await video.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${OUT}/phone.png` })
  await page.setViewportSize({ width: 1280, height: 900 })
  await (await add('Embed')).screenshot({ path: `${OUT}/embed.png` })
  const picture = await add('Picture')
  await picture.screenshot({ path: `${OUT}/picture.png` })
  await picture.getByRole('button', { name: /Google Drive/ }).click()
  const tile = page.locator('.g-pick-tile', { hasText: 'Launch screenshot' })
  await tile.waitFor()
  await page.screenshot({ path: `${OUT}/pick-drive.png` })
  await tile.click()
  await page.locator('.ed-ask-working').waitFor()
  await page.locator('.ed-ask-working').screenshot({ path: `${OUT}/working.png` })
  await expect(page.locator('.ed-figure img').last()).toBeVisible({ timeout: 20_000 })
  console.log('PICKED FROM DRIVE: shown in the doc')
  console.log('ERRORS:', errors.join('\n') || 'none')
})
