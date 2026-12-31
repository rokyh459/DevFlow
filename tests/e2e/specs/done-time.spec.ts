import { seed } from '../support/seed'
import { expect, signIn, test } from '../support/fixtures'

test('a finished task says when it was marked done: in the list, on the board and its window', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 }); await seed(github); await signIn(page, extensionId)
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/done-${name}.png` }) }
  // One finished today, one yesterday, the rest long ago.
  const titles = await page.evaluate(async () => {
    const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const base = await ask(indexedDB.open('devflow-v3')), store = base.transaction('tasks', 'readwrite').objectStore('tasks')
    const done = (await ask(store.getAll())).filter(t => t.status === 'Done'), noon = new Date().setHours(0, 0, 1, 0)
    for (const [i, t] of done.entries()) await ask(store.put({ ...t, completedAt: new Date(noon - (i < 2 ? i : 40) * 86_400_000).toISOString() }))
    base.close()
    return done.map(t => t.title as string)
  })
  expect(titles.length).toBeGreaterThan(1)
  await page.goto(`chrome-extension://${extensionId}/index.html#/inbox`); await page.reload()
  await page.getByRole('button', { name: 'Show', exact: true }).last().click()
  const at = (title: string) => page.getByTestId('task-row').filter({ hasText: title }).getByTestId('done-at')
  await expect(at(titles[0])).toHaveText(/^Done today, .*\d:\d\d/)
  await expect(at(titles[1])).toHaveText(/^Done yesterday, .*\d:\d\d/)
  await at(titles[0]).scrollIntoViewIfNeeded(); await shot('list')
  await page.setViewportSize({ width: 390, height: 844 }); await at(titles[0]).scrollIntoViewIfNeeded(); await expect(at(titles[0])).toBeVisible(); await shot('phone')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('button', { name: `Open ${titles[0]}` }).click()
  await expect(page.getByRole('dialog').or(page.locator('.win')).getByText(/^Today, .*\d:\d\d/).first()).toBeVisible(); await shot('window')
  await page.keyboard.press('Escape')
  await page.getByRole('radio', { name: 'Board' }).or(page.getByRole('tab', { name: 'Board' })).or(page.getByRole('button', { name: 'Board', exact: true })).first().click()
  await expect(page.locator('.board-card').filter({ hasText: titles[0] }).getByTestId('done-at')).toHaveText(/^Done today, /); await shot('board')
})
