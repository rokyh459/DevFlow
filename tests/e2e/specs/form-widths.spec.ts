import { expect, test } from '../support/fixtures'
import { makeWide, squashed } from '../support/squashed'

test('the times of a new habit fit in its window', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 860 })
  await makeWide(app, 420)
  await app.keyboard.press('c')
  await app.keyboard.press('h')
  await expect(app.getByRole('button', { name: 'Set time' })).toBeInViewport({ ratio: 1 })
  await expect.poll(() => squashed(app.getByRole('dialog', { name: 'New habit' }))).toEqual([])
})

test('a wide milestone or task window keeps its facts in view, and its pages on one line', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 760 })
  await app.getByRole('button', { name: 'New project' }).first().click()
  const dialog = app.getByRole('dialog', { name: 'New project' })
  await dialog.getByRole('radio', { name: /No repo yet/ }).check()
  await dialog.getByLabel('Name').fill('Relay')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await app.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Roadmap' }).click()
  await app.getByRole('button', { name: 'Add the first phase' }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Build')
  await app.getByRole('dialog').getByRole('button', { name: 'Add phase' }).click()
  await app.getByRole('textbox', { name: 'Add a milestone' }).fill('Checkout works')
  await app.keyboard.press('Enter')
  await app.getByRole('button', { name: 'Open milestone Checkout works' }).click()
  const window = app.getByRole('complementary', { name: 'Milestone details' }), add = window.getByLabel(/^Add a task/)
  await add.fill('Part 1')
  await app.keyboard.press('Enter')
  await expect(window.getByTestId('task-row')).toHaveCount(1)
  await app.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const base = await done(indexedDB.open('devflow-v3')), store = base.transaction('tasks', 'readwrite').objectStore('tasks')
    const like = (await done(store.getAll())).find(t => t.title === 'Part 1')
    for (let i = 2; i <= 147; i++) await done(store.put({ ...like, id: `part${i}`, number: 1000 + i, title: `Part ${i}`, order: like.order + i }))
    base.close()
  })
  await app.reload()
  await expect(window.getByTestId('task-row')).toHaveCount(20)

  const pages = window.getByRole('navigation', { name: 'Pages of Tasks' })
  const oneLine = () => pages.evaluate(nav => {
    const middles = [...nav.children].map(e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2 })
    return Math.max(...middles) - Math.min(...middles) < 4 && nav.scrollWidth <= nav.clientWidth + 1
  })
  for (const width of [400, 740, 1100]) {
    await makeWide(app, width)
    await pages.scrollIntoViewIfNeeded()
    await expect.poll(oneLine, `its pages at ${width}`).toBe(true)
    await window.getByRole('heading', { name: 'History' }).scrollIntoViewIfNeeded()
    await expect(pages).toContainText('1–20 of 147 tasks')
    if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/milestone-${width}.png` })
    if (width > 720) await expect(window.getByRole('button', { name: 'Finish line reached' })).toBeInViewport({ ratio: 1 })
  }
  await makeWide(app, 740)
  await pages.getByRole('button', { name: 'Next page' }).click()
  await expect(pages).toContainText('21–40 of 147 tasks')
  await expect(pages.getByRole('button', { name: 'Page 2' })).toBeVisible()

  // Lower than its facts are high: the last of them still comes into view.
  await window.getByRole('button', { name: 'Open Part 21', exact: true }).click()
  const task = app.getByRole('complementary', { name: 'Task details' })
  await app.setViewportSize({ width: 1280, height: 420 })
  await task.getByRole('heading', { name: 'Notes' }).scrollIntoViewIfNeeded()
  if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/task-low.png` })
  await expect(task.getByPlaceholder('Add a label')).toBeInViewport()
})
