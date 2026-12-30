import { test, expect, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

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
  await expect.poll(() => page.locator('.home-heat .heat i').count()).toBeGreaterThan(700)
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

test('the columns of Home end together, a project has the same ones, and the page ends with its last card', async ({ blank: page, github, extensionId }) => {
  const { relay } = await seed(github)
  await signIn(page, extensionId)
  await page.setViewportSize({ width: 1600, height: 1000 })
  const columns = () => page.locator('.home-grid:has(> .stack)').evaluate(g => [...g.children].map(c => {
    const last = c.lastElementChild!, box = last.getBoundingClientRect(), rows = [...last.querySelectorAll('.row')]
    return { left: Math.round(box.left), bottom: Math.round(box.bottom), under: Math.round(box.bottom - (rows.at(-1)?.getBoundingClientRect().bottom ?? 0)) }
  }))
  const feed = page.locator('.home-feed', { hasText: 'Recent activity' })
  await expect(page.locator('.home-feed', { hasText: 'GitHub activity' })).toBeVisible()
  const together = () => expect(async () => {
    const [a, b] = await columns()
    expect(Math.abs(a.bottom - b.bottom)).toBeLessThan(2)
    // Filled with lines, not with room under them.
    for (const c of [a, b]) expect(c.under).toBeLessThan(30)
  }).toPass({ timeout: 10_000 })
  await together()
  const before = await feed.locator('.row').count()
  // A longer list on the left: more lines on the right.
  await page.evaluate(() => { document.querySelector<HTMLElement>('.home-grid > .stack > .card')!.style.minHeight = '700px' })
  await expect.poll(() => feed.locator('.row').count()).toBeGreaterThan(before + 3)
  await together()
  const side = (await columns())[1].left
  // Nothing hidden makes it scroll on past the last card.
  await expect(page.locator('.home-heat .heat')).toBeVisible()
  await expect.poll(() => page.locator('#main').evaluate(m => {
    const box = [m, ...m.querySelectorAll('*'), m.parentElement!].find(e => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY))!
    return Math.round(box.scrollHeight - (Math.max(...[...m.querySelectorAll('.card')].map(c => c.getBoundingClientRect().bottom)) - box.getBoundingClientRect().top + box.scrollTop))
  })).toBeLessThan(80)
  await page.evaluate(id => { location.hash = `#/projects/${id}` }, relay.id)
  await expect(page.locator('.home-list', { hasText: 'Milestones' })).toBeVisible()
  await expect(async () => expect((await columns())[1].left).toBe(side)).toPass({ timeout: 10_000 })
})
