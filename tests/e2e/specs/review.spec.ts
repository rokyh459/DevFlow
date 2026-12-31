import { seed } from '../support/seed'
import { expect, signIn, test } from '../support/fixtures'

test('Home tells the time taken and writes the week up in a doc', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 }); await seed(github); await signIn(page, extensionId)
  // The seeded tasks went straight to Done: two of them get a start, two and four days before.
  const given = await page.evaluate(async () => {
    const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    for (const { name } of await indexedDB.databases()) {
      const base = await ask(indexedDB.open(name!))
      if (base.objectStoreNames.contains('tasks')) {
        const store = base.transaction('tasks', 'readwrite').objectStore('tasks'), done = (await ask(store.getAll())).filter(t => t.status === 'Done' && t.size === 'S').slice(0, 2)
        for (const [i, t] of done.entries()) await ask(store.put({ ...t, startedAt: new Date(Date.parse(t.completedAt) - (i + 1) * 2 * 86_400_000).toISOString() }))
        if (done.length) { base.close(); return done.length }
      }
      base.close()
    }
    return 0
  })
  expect(given).toBe(2)
  await page.reload()
  const card = page.locator('.time-card')
  await expect(card.getByRole('row', { name: /^S / })).toHaveText(/S3 daysLongerhalf a day2 days to 4 days2/)
  await expect(card).toHaveCount(1) // the picture kept of the page goes once the page itself is there
  await card.scrollIntoViewIfNeeded()
  if (process.env.SHOTS_DIR) { await card.screenshot({ path: `${process.env.SHOTS_DIR}/time-card.png` }) }
  await card.getByRole('button', { name: 'Weekly review' }).click()
  const form = page.getByRole('dialog', { name: 'Weekly review' })
  await expect(form).toContainText('This week')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/review-form.png` })
  await form.getByRole('button', { name: 'Write it' }).click()
  await expect(page.getByText(/^Week in review: /).first()).toBeVisible()
  for (const name of ['Shipped', 'Stuck', 'Pull requests waiting', 'Next week']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByText('Bump sqlite driver').first()).toBeVisible()
  await expect(page.getByText('(S, 2 days)').first()).toBeVisible()
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/review-doc.png` })
})
