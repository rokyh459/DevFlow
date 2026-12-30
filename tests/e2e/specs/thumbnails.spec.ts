import type { Page } from '@playwright/test'
import { expect, signIn, test } from '../support/fixtures'
import { FakeGoogle } from '../support/fakeGoogle'
import { seed } from '../support/seed'
import { storage } from '../support/storageStub'

/** Pictures show themselves in every list of files: storage, docs, a repo. What can't be drawn keeps its icon. */
const OUT = process.env.OUT
const shoot = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` }) }

/** A photo with colours, drawn in the page. */
const photo = (page: Page, w: number, h: number, type = 'image/png') => page.evaluate(([w, h, type]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, w as number, h as number)
  g.addColorStop(0, '#f97316'); g.addColorStop(0.5, '#db2777'); g.addColorStop(1, '#2563eb')
  x.fillStyle = g; x.fillRect(0, 0, w as number, h as number); x.fillStyle = '#fff'; x.beginPath(); x.arc((w as number) / 2, (h as number) / 2, (h as number) / 5, 0, 7); x.fill()
  return c.toDataURL(type as string).split(',')[1]
}, [w, h, type] as const)

const row = (page: Page, name: string) => page.locator('.cell-open', { hasText: name })

test('storage shows its pictures, once each, and says so when a file only looks like one', async ({ app: page }) => {
  const scrambled = Buffer.from(Array.from({ length: 900 }, (_, i) => (i * 7919 + (i >> 3) * 31 + 75) % 256)).toString('base64')
  await storage(page, {
    'photo.jpg': { type: 'image/jpeg', data: await photo(page, 1600, 900, 'image/jpeg') },
    'image.png': { type: 'application/octet-stream', data: await photo(page, 300, 500) },
    '0b9f3c': { type: 'application/octet-stream', data: await photo(page, 200, 200) },
    'logo.svg': { type: 'image/svg+xml', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#16a34a"/></svg>').toString('base64') },
    'secret-image.png': { type: 'application/octet-stream', data: scrambled },
    'notes.pdf': { type: 'application/pdf', data: 'JVBERi0xLjQ=' },
  })
  await page.evaluate(() => { location.hash = '#/storage/files1?bucket=uploads' })
  for (const name of ['photo.jpg', 'image.png', '0b9f3c', 'logo.svg']) await expect(row(page, name).locator('.thumb img'), name).toBeVisible()
  for (const name of ['secret-image.png', 'notes.pdf', 'invoices']) await expect(row(page, name).locator('.thumb svg'), name).toBeVisible()
  await expect(row(page, 'secret-image.png').locator('img')).toHaveCount(0)
  // With and without a picture, names start at the same place.
  expect(new Set(await page.locator('.cell-open .thumb + *').evaluateAll(all => all.map(el => Math.round(el.getBoundingClientRect().left)))).size).toBe(1)
  // A tall picture doesn't make its row taller, and every name is in the middle of its row.
  const rows = await page.locator('.dt tbody tr, .db-table tbody tr, tbody tr').evaluateAll(all => all.map(tr => { const r = tr.getBoundingClientRect(), n = tr.querySelector('.thumb + *')!.getBoundingClientRect(); return [Math.round(r.height), Math.round(n.top + n.height / 2 - r.top - r.height / 2)] }))
  expect(Math.max(...rows.map(r => r[0])) - Math.min(...rows.map(r => r[0])), JSON.stringify(rows)).toBeLessThanOrEqual(1) // the last has no line under it
  expect(Math.max(...rows.map(r => Math.abs(r[1]))), JSON.stringify(rows)).toBeLessThanOrEqual(1)
  await shoot(page, 's3')

  // After a reload they are there at once, without reading a file again.
  const reads = () => page.evaluate(() => (JSON.parse(sessionStorage.getItem('reads') ?? '[]') as string[]).sort())
  await page.waitForTimeout(300)
  const before = await reads()
  expect(before).toEqual(['0b9f3c', 'image.png', 'logo.svg', 'photo.jpg', 'secret-image.png'])
  await page.reload()
  await expect(page.locator('#root').locator('.cell-open', { hasText: 'photo.jpg' }).locator('.thumb img')).toBeVisible()
  await expect(page.locator('#snapshot')).toHaveCount(0)
  expect(await reads()).toEqual(before)

  await row(page, 'image.png').first().click()
  const open = page.locator('.db-object')
  await expect.poll(() => open.locator('img').evaluate(el => (el as HTMLImageElement).naturalWidth).catch(() => 0)).toBeGreaterThan(100)
  await shoot(page, 's3-open')
  await page.keyboard.press('Escape')
  await row(page, 'secret-image.png').click()
  await expect(page.getByText('Not readable as a picture')).toBeVisible()
  await expect(page.locator('.db-object', { hasText: 'Not readable as a picture' }).locator('img')).toHaveCount(0)
  await shoot(page, 's3-scrambled')

  await page.keyboard.press('Escape')
  await page.evaluate(() => localStorage.setItem('devflow-theme', 'light'))
  await page.setViewportSize({ width: 390, height: 800 })
  await page.reload()
  await page.waitForTimeout(900)
  await shoot(page, 's3-phone')
})

test('docs show their pictures, and so does the list of attached files', async ({ app: page }) => {
  const png = await photo(page, 640, 400)
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await expect(page.getByText('No docs yet')).toBeVisible()
  const picker = page.locator('input[type="file"]').first()
  await picker.waitFor({ state: 'attached' })
  await picker.setInputFiles([{ name: 'hero.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, { name: 'costs.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') }])
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await expect(page.locator('.main .thumb img:visible').first()).toBeVisible()
  await page.waitForTimeout(400)
  await shoot(page, 'docs')
  await page.evaluate(() => { location.hash = '#/settings/storage' })
  await expect(page.locator('.set-icon .thumb img')).toBeVisible()
  await shoot(page, 'settings')

  // In a doc's text, shown as a file.
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  const id = (await row(page, 'hero.png').getAttribute('href'))!.split('/').pop()!
  await page.getByPlaceholder('Name a new doc…').fill('With a file')
  await page.getByRole('button', { name: 'Create doc' }).click()
  const text = page.locator('.ProseMirror')
  await text.waitFor()
  await text.evaluate((el, id) => (el as any).editor.chain().focus().insertContent({ type: 'fileChip', attrs: { src: `file:${id}`, name: 'hero.png' } }).run(), id)
  await expect(page.locator('.ed-chip')).toBeVisible()
  await shoot(page, 'chip')
  await expect(page.locator('.ed-chip .thumb img')).toBeVisible()
})

test('a repo shows its pictures in a folder, in the tree and in what a commit changed', async ({ blank: page, github, extensionId }) => {
  const { relay } = await seed(github)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#7c3aed"/></svg>'
  await signIn(page, extensionId)
  github.push('octo/relay', { 'logo.svg': svg, 'shot.png': Buffer.from(await photo(page, 640, 400), 'base64') })
  const at = `chrome-extension://${extensionId}/index.html#/projects/${relay.id}/github`
  await page.goto(`${at}?show=code`)
  for (const name of ['logo.svg', 'shot.png']) await expect(page.locator('.gh-file', { hasText: name }).locator('.thumb img'), name).toBeVisible()
  await shoot(page, 'code')
  await page.getByRole('button', { name: 'Open shot.png' }).click()
  await expect(page.locator('.gh-tree .thumb img')).toHaveCount(2)
  await expect(page.locator('.gh-image img')).toBeVisible()
  await shoot(page, 'code-tree')
  await page.goto(`${at}?show=commits&commit=${github.repo('octo/relay').refs.get('main')}`)
  await expect(page.locator('.diff-image img').first()).toBeVisible()
  await shoot(page, 'commit')
})

test('Google Drive shows its pictures', async ({ app: page, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, page)
  const folder = google.files.find(f => f.name === 'Architecture.png')!.parents![0]
  await page.evaluate(to => { location.hash = to }, `#/google/drive/${folder}`)
  await expect(row(page, 'Architecture.png').locator('.thumb img')).toBeVisible()
  await shoot(page, 'drive')
})
