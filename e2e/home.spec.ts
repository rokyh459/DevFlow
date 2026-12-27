import { test, expect, signIn } from './fixtures'
import { seed } from './seed'

test('Home is a dashboard: numbers, charts, and everything can be made from it', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(150_000) // the charts draw slowly without a graphics card
  await page.setViewportSize({ width: 1440, height: 1000 })
  await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  await expect(page.locator('.home-stats .stat-card')).toHaveCount(4)
  await expect(page.getByRole('list', { name: '9 open tasks by status' })).toContainText('In Progress1')
  await expect(page.locator('.flow-band')).toHaveCount(14)
  for (const [name, bars] of [['3 months', 13], ['1 year', 12], ['All', 14]] as const) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.locator('.flow-band')).toHaveCount(bars)
  }
  // The last year fills the card, and the years before it are a scroll away.
  await expect(page.locator('.home-heat')).toContainText(/since \d{4}/)
  expect(await page.locator('.home-heat .heat i').count()).toBeGreaterThan(700)
  const years = page.locator('.home-heat .side-scroll-view'), today = page.locator('.home-heat').getByRole('button', { name: 'Today' })
  await years.hover()
  await page.mouse.wheel(0, -600)
  await expect.poll(() => years.evaluate(el => el.scrollLeft)).toBeLessThan(-400)
  await today.click()
  await expect(today).toBeHidden()
  // Still sliding back to today, it hides the tooltip again: point until it has stopped.
  await expect(async () => {
    await page.mouse.move(0, 0)
    await page.locator('.home-heat .heat i').last().hover()
    await expect(page.locator('.heat-tip')).toContainText(/contributions?/, { timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await expect(page.locator('.home-list', { hasText: 'GitHub activity' })).toContainText('Retry failed deliveries with backoff')

  const create = page.locator('.page-actions')
  for (const name of ['New note', 'New doc', 'New snippet', 'New project']) {
    await create.getByRole('button', { name }).click()
    await expect(page.getByRole('dialog', { name })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name })).toBeHidden()
  }
  await create.getByRole('button', { name: 'New task' }).click()
  const dialog = page.getByRole('dialog', { name: 'New task' })
  await dialog.getByLabel('Title').fill('Made from Home')
  await dialog.getByRole('button', { name: 'Add task' }).click()
  await expect(page.locator('.home-list', { hasText: 'Recent activity' })).toContainText('Made from Home')

  // In the side panel the same things are behind one button, and nothing runs off the side.
  await page.setViewportSize({ width: 420, height: 860 })
  await create.getByRole('button', { name: 'New' }).click()
  await expect(page.getByRole('menuitem')).toHaveText([/^New task/, /^New note/, /^New doc/, /^New snippet/, /^New project/]) // each with its keys
  expect(await page.locator('.home-list').evaluateAll(all => all.every(el => el.getBoundingClientRect().right <= innerWidth))).toBe(true)

  // A project's GitHub tab has the same for its own repo.
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.keyboard.press('Escape')
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^GitHub/ }).click()
  await expect(page.locator('.gh-activity')).toContainText(/Commits on main\d+ since .*Streak.*Busiest day/)
  await expect(page.locator('.gh-activity .heat i')).toHaveCount(365)

  // Tasks from long ago are a scroll away in the chart too.
  await page.evaluate(async () => {
    // DevFlow has more than one database: the one with the tasks.
    const holds = (name: string) => new Promise<boolean>(ok => { const open = indexedDB.open(name); open.onerror = () => ok(false); open.onsuccess = () => { ok(open.result.objectStoreNames.contains('tasks')); open.result.close() } })
    let name = ''
    for (const d of await indexedDB.databases()) if (await holds(d.name!)) { name = d.name!; break }
    await new Promise<void>((done, fail) => {
      const open = indexedDB.open(name)
      open.onsuccess = () => {
        const tx = open.result.transaction('tasks', 'readwrite'), all = tx.objectStore('tasks').getAll()
        all.onsuccess = () => all.result.forEach((t, i) => tx.objectStore('tasks').put({ ...t, createdAt: new Date(Date.now() - i * 9 * 86_400_000).toISOString() }))
        tx.oncomplete = () => { open.result.close(); done() }
        tx.onerror = fail
      }
    })
    localStorage.setItem('devflow-home-range', '2w')
    location.hash = '#/home'
    location.reload()
  })
  const chart = page.locator('#root .home-chart', { hasText: 'Finished and added' }), bars = chart.locator('.side-scroll-view')
  await expect(bars).toHaveAttribute('data-can', 'true')
  await expect(page.locator('#snapshot')).toHaveCount(0)
  await bars.hover()
  await page.mouse.wheel(0, -900)
  await expect(chart.locator('.chart-legend time')).toContainText('–')
  await expect(chart.locator('.chart-legend')).toContainText(/[1-9] added/)
  await chart.getByRole('button', { name: 'Today' }).click()
  await expect(chart.locator('.chart-legend time')).toBeHidden()
})

test('Home and a project share their columns, and the columns of a row end together', async ({ blank: page, github, extensionId }) => {
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.setViewportSize({ width: 1600, height: 1000 })
  const edges = () => page.locator('.home-grid:has(> .stack):visible').evaluateAll(grids => grids.map(g => [...g.children].filter(c => c.children.length).slice(0, 2).map(c => {
    const last = c.lastElementChild!.getBoundingClientRect()
    return { left: Math.round(last.left), bottom: Math.round(last.bottom) }
  })))
  await expect(page.locator('.home-list', { hasText: 'GitHub activity' })).toBeVisible()
  await expect(async () => {
    const rows = (await edges()).filter(r => r.length === 2)
    expect(rows.length).toBeGreaterThan(1)
    for (const [a, b] of rows) { expect(Math.abs(a.bottom - b.bottom)).toBeLessThan(2); expect(b.left).toBe(rows[0][1].left) }
  }).toPass({ timeout: 10_000 })
  const side = (await edges())[0][1].left
  await page.evaluate(id => { location.hash = `#/projects/${id}` }, relay.id)
  await expect(page.locator('.home-list', { hasText: 'Ready to start' })).toBeVisible()
  await expect(async () => expect((await edges())[0][1].left).toBe(side)).toPass({ timeout: 10_000 })
})
