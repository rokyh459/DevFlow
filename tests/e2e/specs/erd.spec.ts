import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, settled, test } from '../support/fixtures'
import { OUT, shoot, code, text, stored, prose, create, done, open, drawn } from '../support/erd'

const shoot1 = async (page: Page, name: string) => { if (OUT) { mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: `${OUT}/${name}.png` }) } }

if (OUT) test.setTimeout(150_000)

test('an ER diagram is made, written, changed on the canvas, undone and turned into tasks', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'example')
  await drawn(page)
  await page.waitForTimeout(800)
  await shoot(page, 'example')
  await expect.poll(async () => (await stored(page)).text).toContain('users')
  // In the doc it is a picture. Opened again and only looked at, nothing is saved over it.
  await done(page)
  await expect(page.locator('#root .erd-svg')).toBeVisible()
  await shoot(page, 'in-doc')
  await page.waitForTimeout(1500)
  const first = (await stored(page)).body
  expect((await stored(page)).format).toBe('md')
  await open(page); await drawn(page); await page.waitForTimeout(600); await page.keyboard.press('Escape')
  await expect(page.locator('.erd-page')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect((await stored(page)).body).toBe(first)
  await open(page); await drawn(page)

  // Written in the code: drawn, and saved with where the tables stand.
  await code(page).click(); await page.keyboard.press('Control+End')
  await page.keyboard.type('\ntags {\n  id uuid pk\n', { delay: 15 })
  await expect.poll(async () => Object.keys((await stored(page)).places ?? {}).includes('tags')).toBe(true)
  const before = await stored(page)

  // Added by a double click on empty canvas, named in the panel, undone from the code.
  const canvas = page.locator('.erd .db-diagram > canvas').first(), box = (await canvas.boundingBox())!
  await page.mouse.dblclick(box.x + 24, box.y + box.height - 60)
  const panel = page.locator('.erd-side')
  await expect(panel).toBeVisible()
  await panel.getByLabel('Name of the table').fill('invoices'); await page.keyboard.press('Enter')
  await expect.poll(() => text(page)).toContain('invoices {')
  await panel.getByLabel(/^New column/).fill('total decimal(10,2) null'); await page.keyboard.press('Enter')
  await expect.poll(() => text(page)).toContain('total decimal(10,2) null')
  await panel.getByRole('button', { name: 'Violet' }).click()
  await expect.poll(() => text(page)).toMatch(/invoices \[color: purple\] \{/)
  await expect.poll(async () => !!(await stored(page)).places.invoices).toBe(true)
  await shoot(page, 'panel')
  // Scrolled, what goes under the header fades out.
  await page.setViewportSize({ width: 1280, height: 420 })
  const body = page.locator('.erd-side > .edge-y'), edge = () => body.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--edge-a')))
  expect(await edge()).toBe(0)
  await body.evaluate(el => { el.scrollTop = 30 }); await expect.poll(edge).toBeGreaterThan(5)
  await shoot1(page, 'faded')
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(400)
  // A relation shows both ends, leads to the other table, and says its kind with the names of the two.
  await page.locator('.erd-side').getByRole('button', { name: 'Close' }).click()
  const spot = await stored(page), view = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, spot.id)
  await page.mouse.click(box.x + view.x + (spot.places.projects[0] + 80) * view.k, box.y + view.y + (spot.places.projects[1] + 20) * view.k)
  const row = page.locator('.erd-relations li')
  await expect(row).toContainText('owner_id'); await expect(row).toContainText('users.id')
  await shoot(page, 'relation')
  // Made wider by its edge, kept for the next table and after closing, and put back with a double click.
  const wide = async () => (await panel.boundingBox())!.width, usual = await wide(), grip = panel.getByRole('separator'), g = (await grip.boundingBox())!
  await page.mouse.move(g.x + 5, g.y + 100); await page.mouse.down(); await page.mouse.move(g.x - 115, g.y + 120, { steps: 5 }); await page.mouse.up()
  expect(Math.round(await wide())).toBe(Math.round(usual + 120))
  await shoot1(page, 'wide')
  await grip.focus(); await page.keyboard.press('ArrowRight'); expect(Math.round(await wide())).toBe(Math.round(usual + 104))
  await row.getByRole('button', { name: 'users.id' }).click(); await expect(panel.getByLabel('Name of the table')).toHaveValue('users')
  expect(Math.round(await wide())).toBe(Math.round(usual + 104))
  await row.getByRole('button', { name: 'projects.owner_id' }).click(); await expect(panel.getByLabel('Name of the table')).toHaveValue('projects')
  await grip.dblclick(); expect(Math.round(await wide())).toBe(Math.round(usual))
  await row.getByRole('combobox').click(); await page.waitForTimeout(300); await shoot1(page, 'kinds')
  await page.getByRole('option', { name: /One to one/ }).click()
  await expect.poll(() => text(page)).toContain('projects.owner_id - users.id')
  await row.getByRole('button', { name: 'users.id' }).click()
  await expect(panel.getByLabel('Name of the table')).toHaveValue('users')
  const kept = (await stored(page)).places
  for (const [name, at] of Object.entries(before.places)) expect(kept[name], name).toEqual(at)
  await code(page).click()
  for (let i = 0; i < 12 && (await text(page)).includes('[color: purple]'); i++) await page.keyboard.press('Control+z')
  expect(await text(page)).not.toContain('[color: purple]')

  // A line that can't be read is said under the code, and the rest stays drawn.
  await page.keyboard.press('Control+End'); await page.keyboard.type('\nusers >\n')
  await expect(page.locator('.erd-problem')).toBeVisible()
  await shoot(page, 'problem', false)

  await page.waitForTimeout(1500)
  await page.reload(); await page.waitForFunction(() => !document.getElementById('snapshot')); await open(page); await drawn(page)
  expect(await text(page)).toContain('invoices')

  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'SQL…' }).click(); await settled(page)
  await expect(page.locator('.erd-sql')).toContainText('CREATE TABLE')
  await shoot(page, 'sql')
  await page.locator('.win').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /^(Make tasks|Tasks)$/ }).click(); await settled(page)
  await shoot(page, 'tasks', false)
  await page.getByRole('button', { name: /^Make \d+ tasks$/ }).click()
  await expect(page.locator('.win')).toHaveCount(0)
  await done(page)
  await page.evaluate(() => { location.hash = '#/inbox' })
  await expect(page.getByText(/invoices/).first()).toBeVisible()
})

test('a line pulled from a column to a table ties them', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'empty')
  await drawn(page)
  await code(page).click()
  await code(page).evaluate((el, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, 'users {\n  id uuid pk\n}\nposts {\n  id uuid pk\n}\n')
  await expect.poll(async () => Object.keys((await stored(page)).places ?? {}).length).toBe(2)
  await page.waitForTimeout(1200)
  // Where the rows are on screen: from the places that are stored and the view, which is written down when the page is left.
  const box = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!, { places, id } = await stored(page)
  const view = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, id)
  const on = (x: number, y: number): [number, number] => [box.x + view.x + x * view.k, box.y + view.y + y * view.k]
  const from = on(places.posts[0] + 264, places.posts[1] + 38 + 14), to = on(places.users[0] + 100, places.users[1] + 12)
  await page.mouse.move(from[0] - 3, from[1]); await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 20, { steps: 6 }); await page.mouse.move(...to, { steps: 6 })
  await shoot1(page, 'pull')
  await page.mouse.up()
  // From a key to a table: that table gets the column that points back.
  await expect.poll(() => text(page)).toContain('post_id uuid fk')
  expect(await text(page)).toContain('posts.id < users.post_id')
  await page.waitForTimeout(500)
  await shoot1(page, 'pulled')
})

test('the planner goes back to the doc, or gets small in it and large again, with nothing lost', async ({ app: page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await create(page, 'example'); await drawn(page)
  await code(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type('tags {\n  id uuid pk')
  await page.getByRole('button', { name: 'Minimize into the doc' }).click()
  const small = page.locator('.erd-page.in-doc')
  await expect(small).toBeVisible()
  await expect(prose(page)).toBeVisible()
  const box = (await small.boundingBox())!
  expect(box.width).toBeGreaterThan(400); expect(box.width).toBeLessThan(1000); expect(box.height).toBeGreaterThan(300)
  await page.waitForTimeout(700)
  // All tables stay in view when the space for them changes.
  const inView = async () => {
    const { places, id } = await stored(page), at = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
    const v = await page.evaluate(id => { dispatchEvent(new PageTransitionEvent('pagehide')); return JSON.parse(sessionStorage.getItem(`devflow-erd:${id}:left`)!).view }, id)
    return Object.values(places).every(([x, y]) => x * v.k + v.x >= 0 && y * v.k + v.y >= 0 && (x + 264) * v.k + v.x <= at.width && (y + 40) * v.k + v.y <= at.height)
  }
  expect(await inView()).toBe(true)
  for (const name of ['Diagram', 'Both']) { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(400); expect(await inView(), name).toBe(true) }
  await shoot(page, 'small')
  // Worked on where it is: the canvas takes a double click, the panel a name, and the doc none of the keys.
  const canvas = (await page.locator('.erd .db-diagram > canvas').first().boundingBox())!
  await page.mouse.dblclick(canvas.x + 30, canvas.y + canvas.height - 70)
  await page.locator('.erd-side').getByLabel('Name of the table').fill('extra'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await stored(page)).text).toMatch(/tags \{[^]*extra \{/)
  await prose(page).locator('> p').last().click(); await page.keyboard.type('Beside it.')
  await expect(small).toBeVisible()
  await expect.poll(async () => (await stored(page)).body).toContain('Beside it.')
  // And back in the code, by mouse and by keyboard.
  await code(page).click(); await page.keyboard.press('Control+End'); await page.keyboard.type('more { id int')
  await expect.poll(async () => (await stored(page)).text).toContain('more { id int')
  await prose(page).locator('> p').last().click(); await page.keyboard.type(' And again.')
  await code(page).focus(); await page.keyboard.press('Control+End'); await page.keyboard.type('// said')
  await expect.poll(async () => (await stored(page)).text).toContain('// said')
  expect((await stored(page)).body).toContain('Beside it. And again.')
  await page.getByRole('button', { name: 'Full screen' }).click()
  await expect(page.locator('.erd-page:not(.in-doc)')).toBeVisible()
  await expect(page.locator('.erd').getByRole('button', { name: 'Back to the doc' })).toBeVisible()
  await page.waitForTimeout(400); await shoot(page, 'full')
  await page.getByRole('button', { name: 'Back to the doc' }).click()
  await expect(page.locator('.erd-page')).toHaveCount(0)
  await expect(page.locator('#root .erd-svg')).toContainText('extra')
  // Pointing at the picture offers both.
  await page.locator('#root .ed-erd-frame').hover(); await page.waitForTimeout(300); await shoot(page, 'hover')
  await page.locator('#root .ed-erd-frame').hover()
  await page.getByRole('button', { name: 'Edit here' }).click(); await expect(small).toBeVisible(); await done(page)
  await page.locator('#root .ed-erd-frame').hover()
  await page.getByRole('button', { name: 'Full screen' }).click(); await expect(page.locator('.erd-page:not(.in-doc)')).toBeVisible(); await done(page)
  // Opened small when it was left small.
  await open(page); await page.getByRole('button', { name: 'Minimize into the doc' }).click(); await done(page)
  await open(page); await expect(small).toBeVisible()
  await done(page)
})
