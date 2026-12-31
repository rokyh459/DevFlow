import { mkdirSync } from 'node:fs'
import { test } from '../support/fixtures'
import { FakeGoogle } from '../support/fakeGoogle'

/** Not a test: the Google pages in both themes, for looking at. SHOTS=1 OUT=<dir> npx playwright test google */
const OUT = process.env.OUT ?? 'build/test-results/google'

test('google pages', async ({ app: page, context }) => {
  test.setTimeout(300_000)
  mkdirSync(OUT, { recursive: true })
  const google = new FakeGoogle()
  await google.connect(context, page)
  const doc = google.files.find(f => f.name === 'Relay launch plan')!.id, sheet = google.files.find(f => f.name === 'Delivery costs')!.id
  const call = google.events.find(e => e.summary.startsWith('Move'))!.id
  const screens: [string, string][] = [
    ['drive', 'google/drive'], ['docs', 'google/docs'], ['doc', `google/docs/file/${doc}?view=plain`], ['doc-edit', `google/docs/file/${doc}?edit=markdown`], ['sheet', `google/docs/file/${sheet}?view=plain`],
    ['month', 'google/calendar?view=month'], ['week', 'google/calendar?view=week'], ['list', 'google/calendar?view=list'], ['event', `google/calendar?view=month&event=${call}&cal=ana@example.com`],
    ['mail', 'google/gmail'], ['thread', 'google/gmail/inbox/t1'], ['drafts', 'google/gmail/drafts/t6'], ['photos', 'google/photos'], ['connections', 'settings/connections'],
  ]
  const only = process.env.ONLY?.split(',')
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    for (const [size, width, height] of [['full', 1440, 900], ['narrow', 420, 860]] as const) {
      await page.setViewportSize({ width, height })
      await page.reload()
      await page.waitForTimeout(500)
      for (const [name, path] of screens) {
        if (only && !only.includes(name)) continue
        await page.evaluate(h => { location.hash = `#/${h}` }, path)
        await page.waitForTimeout(900)
        await page.screenshot({ path: `${OUT}/${name}-${size}-${theme}.png` })
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.evaluate(() => { location.hash = '#/google/calendar?view=month' })
    await page.getByRole('button', { name: 'New event', exact: true }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${OUT}/new-event-${theme}.png` })
    await page.keyboard.press('Escape')
    await page.evaluate(() => { location.hash = '#/google/gmail/inbox/t1' })
    await page.getByRole('button', { name: 'Reply', exact: true }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${OUT}/reply-${theme}.png` })
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
})
