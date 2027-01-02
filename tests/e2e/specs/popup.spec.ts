import { test, expect, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

/* The toolbar popup is the app at 800×600: Home is the dashboard, the menu at the top left opens every page. */

test('the popup does the work itself: the dashboard, a task opened in place, and every page under the menu', async ({ blank: app, github, context, extensionId }) => {
  await seed(github)
  await signIn(app, extensionId)
  await app.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 800, height: 600 })
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html`)

  // Home is the dashboard, across the whole stage.
  await expect(popup.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  const page = await popup.locator('.page').boundingBox(), stage = await popup.locator('.stage').boundingBox()
  expect(page!.width).toBeGreaterThan(stage!.width - 2)

  // The menu is the sidebar: every page, and it closes when one is picked.
  const menu = popup.locator('.p-head').getByRole('button', { name: /Menu/ })
  await menu.click()
  const sidebar = popup.getByRole('complementary', { name: 'Sidebar' })
  await expect(sidebar).toBeVisible()
  await sidebar.getByRole('link', { name: 'Tasks' }).click()
  await expect(popup).toHaveURL(/#\/inbox/)
  await expect(sidebar).toBeHidden()

  // A task opens here, not in a tab.
  await popup.locator('.row-open').first().click({ position: { x: 130, y: 16 } })
  await expect(popup).toHaveURL(/task=/)
  await popup.getByRole('complementary', { name: 'Task details' }).getByRole('button', { name: 'Close' }).click()

  await menu.click()
  await sidebar.getByRole('link', { name: 'Snippets' }).click()
  await expect(popup).toHaveURL(/#\/snippets/)

  // Projects has a button of its own, right after Home. It closes the menu too.
  await menu.click()
  await popup.locator('.p-home + .p-projects').click()
  await expect(popup).toHaveURL(/#\/projects$/)
  await expect(sidebar).toBeHidden()
  await expect(popup.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible()
  if (process.env.SHOTS_DIR) await popup.screenshot({ path: `${process.env.SHOTS_DIR}/popup-projects.png` })

  // Opened again, it is where it was left: the page, and as far down it.
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html#/home`)
  await popup.locator('.home-stats').waitFor()
  await popup.locator('#main').evaluate(el => { el.scrollTop = 600 })
  await popup.waitForTimeout(300)
  await popup.close()
  const again = await context.newPage()
  await again.setViewportSize({ width: 800, height: 600 })
  await again.goto(`chrome-extension://${extensionId}/popup.html`)
  const app2 = again.frameLocator('iframe')
  await expect.poll(() => app2.locator('#main').evaluate(el => [location.hash, el.scrollTop])).toEqual(['#/home', 600])
})

test('closing the popup keeps what was being typed, and it opens again on the page as it was', async ({ app, context, extensionId }) => {
  await app.reload()
  const open = async (hash = '') => {
    const p = await context.newPage()
    await p.setViewportSize({ width: 800, height: 600 })
    await p.goto(`chrome-extension://${extensionId}/popup-app.html${hash}`)
    return p
  }
  let popup = await open('#/inbox/notes')
  const text = () => popup.locator('.ProseMirror').first()
  await text().click()
  await popup.keyboard.type('Remember the milk')
  await popup.getByRole('button', { name: 'Title', exact: true }).click()
  await popup.getByLabel('Title').fill('Shopping')
  await text().click()
  await popup.keyboard.type(' and eggs')
  // Gone without a moment to save, like a popup losing focus.
  await popup.waitForTimeout(1200)
  await popup.close()

  popup = await open()
  // The last picture of the popup is up before the app is, then the app takes over.
  expect(await popup.evaluate(() => !!(window as any).__devflowSnapshot)).toBe(true)
  await expect(popup).toHaveURL(/#\/inbox\/notes/)
  await expect(text()).toHaveText('Remember the milk and eggs')
  await expect(popup.getByLabel('Title')).toHaveValue('Shopping')
  await expect(popup.locator('#snapshot')).toHaveCount(0)

  // Once it's added, the draft is done: opened again, the box is empty and the note is in the list.
  await popup.getByRole('button', { name: 'Add note' }).click()
  await expect(popup.getByText('Shopping').first()).toBeVisible()
  await popup.waitForTimeout(1200)
  await popup.close()
  popup = await open()
  await expect(popup.getByText('Shopping').first()).toBeVisible()
  await popup.waitForTimeout(1500)
  await expect(text()).toHaveText('')
})

test('a change made just before the popup closes is kept, and a window open in it is there at once when it opens again', async ({ app, context, extensionId }) => {
  await app.reload()
  const notes = () => app.evaluate(() => new Promise<any[]>(ok => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result) } }
  }))
  const open = async (hash = '') => {
    const p = await context.newPage()
    await p.setViewportSize({ width: 800, height: 600 })
    await p.goto(`chrome-extension://${extensionId}/popup-app.html${hash}`)
    return p
  }
  let popup = await open('#/inbox/notes')
  await popup.locator('.ProseMirror').first().click()
  await popup.keyboard.type('Pack the books')
  await popup.getByRole('button', { name: 'Add note' }).click()
  await popup.locator('.note-open').click()
  const win = popup.getByRole('dialog')
  // Typed and closed at once: no pause for the note to save itself, no leaving the field.
  await win.getByLabel('Title').fill('Moving day')
  await popup.close()
  await expect.poll(async () => (await notes()).find(n => n.body === 'Pack the books')?.title).toBe('Moving day')

  // A switch flipped and closed at once.
  popup = await open()
  await popup.getByRole('dialog').getByRole('switch', { name: 'Pinned' }).click()
  await popup.close()
  await expect.poll(async () => (await notes()).find(n => n.body === 'Pack the books')?.pinned).toBe(true)

  // Opened again on the note: the window is in the very first picture, not a moment later.
  popup = await context.newPage()
  await popup.setViewportSize({ width: 800, height: 600 })
  const seen: boolean[] = []
  const goto = popup.goto(`chrome-extension://${extensionId}/popup-app.html`, { waitUntil: 'commit' })
  await goto
  for (let i = 0; i < 30; i++) {
    seen.push(await popup.evaluate(() => [...document.querySelectorAll('.win')].some(w => { const r = w.getBoundingClientRect(); return r.height > 100 && getComputedStyle(w).opacity === '1' && !w.getAnimations().length })).catch(() => false))
    await popup.waitForTimeout(50)
  }
  // In the very first frames (the picture), and it stays: no rising in, no gap when the picture goes.
  const first = seen.indexOf(true)
  expect(first).toBeGreaterThanOrEqual(0)
  expect(first).toBeLessThanOrEqual(2)
  // Once there it stays there.
  expect(seen.slice(first).every(Boolean)).toBe(true)
})

test('Inspect has its button over any page, and its panel says when there is nothing to inspect', async ({ app, context, extensionId }) => {
  await app.reload() // signed in
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 800, height: 600 })
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html`) // over DevFlow's own page
  // Playwright can't open Chrome's own panel: what it is asked for is kept, and opened here.
  const tab = await popup.evaluate(async () => {
    chrome.sidePanel.setOptions = async o => { document.body.dataset.panel = o.path }
    chrome.sidePanel.open = async o => { document.body.dataset.beside = String(o.tabId); return new Promise(() => {}) }
    return (await chrome.tabs.getCurrent())!.id!
  })
  await popup.getByRole('button', { name: 'Inspect this page' }).click()
  const body = popup.locator('body')
  await expect(body).toHaveAttribute('data-beside', String(tab))
  await expect(body).toHaveAttribute('data-panel', `index.html#/inspect?tab=${tab}`)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  await expect(app.getByText('Only websites can be inspected')).toBeVisible()
})
