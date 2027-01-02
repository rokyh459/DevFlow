import type { Page } from '@playwright/test'
import { APP_FINDS } from '../../../packages/app/src/shell/settingsFinds'
import { ROUTINE_FINDS } from '../../../packages/modules/src/routine/ui/settings/find'
import { expect, test } from '../support/fixtures'

const shot = async (app: Page, name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/settings-${name}.png`, animations: 'disabled' }) }
const windowOf = (app: Page) => app.locator('.win', { has: app.locator('.set-window') })

test('the list of settings has room, and shows the page that is open also when it has to scroll', async ({ app }) => {
  const nav = windowOf(app).getByRole('navigation', { name: 'Settings sections' }), first = nav.getByRole('link', { name: 'GitHub' }), last = nav.getByRole('link', { name: 'Trash' })
  await app.setViewportSize({ width: 1280, height: 940 })
  await app.evaluate(() => { location.hash = '#/home?settings=account' })
  await expect(first).toBeInViewport({ ratio: 1 })
  await expect(last).toBeInViewport({ ratio: 1 })
  await app.waitForTimeout(400)
  expect((await first.boundingBox())!.height).toBeGreaterThanOrEqual(36)
  await shot(app, 'list')
  await app.setViewportSize({ width: 1280, height: 600 })
  await expect(last).not.toBeInViewport()
  await app.evaluate(() => { location.hash = '#/home?settings=trash' })
  await expect(last).toBeInViewport({ ratio: 1 })
  await shot(app, 'list-short')
})

test('settings open over the page, one section at a time, and Back closes them', async ({ app }) => {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  await app.getByRole('link', { name: /^Settings, signed in/ }).click()
  const win = windowOf(app), nav = win.getByRole('navigation', { name: 'Settings sections' }), current = nav.locator('[aria-current]')
  await expect(win).toBeVisible()
  await expect(app).toHaveURL(/#\/inbox\?settings=account$/)
  await expect(app.getByLabel(/^Write down anything/)).toBeVisible()
  await expect(nav.getByRole('heading')).toHaveText(['You', 'Workspace', 'Features', 'Connections', 'Data'])
  await expect(nav.getByRole('link')).toHaveCount(15)
  let size: unknown
  for (const [name, id] of [['General', 'workspace'], ['Google', 'connections'], ['Notifications', 'notifications'], ['Backup', 'backup'], ['Trash', 'trash']]) {
    await nav.getByRole('link', { name }).click()
    await expect(current).toHaveText(name)
    await expect(app).toHaveURL(new RegExp(`settings=${id}$`))
    await expect(app.locator('.set-section')).toHaveCount(1)
    await expect(app.locator(`#settings-${id}`)).toBeVisible()
    // The same on every page, once it has opened.
    if (size) expect(await win.boundingBox()).toEqual(size)
    else { await app.waitForTimeout(400); size = await win.boundingBox() }
  }
  await app.goBack()
  await expect(current).toHaveText('Backup')
  await app.reload()
  await expect(current).toHaveText('Backup')
  await win.getByRole('button', { name: 'Close' }).click()
  await expect(win).toHaveCount(0)
  await expect(app).toHaveURL(/#\/inbox$/)
})

test('old addresses of settings open the window over the last page', async ({ app }) => {
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  await expect(app).toHaveURL(/#\/inbox/)
  await app.evaluate(() => { location.hash = '#/settings/statuses' })
  await expect(app).toHaveURL(/#\/inbox\?settings=statuses$/)
  await expect(windowOf(app).getByRole('heading', { name: 'Task statuses' })).toBeInViewport()
  await app.evaluate(() => { location.hash = '#/settings/data' })
  await expect(windowOf(app).getByRole('heading', { name: 'Your data' })).toBeInViewport()
})

test('a setting is found by another name, changed, and put back', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/settings' })
  const win = windowOf(app), search = win.getByRole('searchbox', { name: 'Find a setting' }), from = win.getByLabel('Working hours from')
  await expect(search).toBeFocused()
  await search.fill('hours to plan')
  await shot(app, 'search')
  await search.press('Enter')
  await expect(win.getByRole('button', { name: 'Planning', pressed: true })).toBeVisible()
  await expect(win.locator('[data-setting="working-hours"]')).toHaveAttribute('data-found', 'true')
  const reset = win.getByRole('button', { name: 'Reset Working hours' })
  await expect(reset).toHaveCount(0)
  // Folded away: it is unfolded.
  await search.fill('usual length')
  await search.press('Enter')
  await win.getByRole('combobox', { name: 'Usual length of a block' }).click()
  await app.getByRole('option', { name: '30 min' }).click()
  await win.getByRole('button', { name: 'Reset Usual length of a block' }).click()
  await expect(win.getByRole('combobox', { name: 'Usual length of a block' })).toContainText('60 min')
  await app.getByRole('button', { name: 'Undo' }).click()
  await expect(win.getByRole('combobox', { name: 'Usual length of a block' })).toContainText('30 min')
  await expect(from).toBeVisible()
  await search.fill('nothing like it')
  await expect(win.getByText('No setting for “nothing like it”')).toBeVisible()
  await search.press('Escape')
  await expect(win.getByRole('navigation', { name: 'Settings sections' })).toBeVisible()
})

test('every setting the search offers is on its page', async ({ app }) => {
  // Only there with Google connected, or with a project.
  const later = ['routine-calendar', 'notify-projects']
  await app.evaluate(() => { location.hash = '#/settings' })
  await expect(windowOf(app)).toBeVisible()
  for (const f of [...APP_FINDS, ...ROUTINE_FINDS.flatMap(r => r.items)].filter(x => !later.includes(x.id))) {
    await app.evaluate(place => { location.hash = `#/home?settings=${place}` }, `${f.section}/${f.id}`)
    await expect(app.locator(`[data-setting="${f.id}"]`), f.id).toHaveAttribute('data-found', 'true')
    await expect(app.locator(`[data-setting="${f.id}"]`), f.id).toBeInViewport()
  }
})

test('the parts of the routine are across from its title, and under it where there is no room', async ({ app }) => {
  const title = windowOf(app).getByRole('heading', { name: 'Routine', level: 2 }), parts = windowOf(app).getByRole('group', { name: 'Part of the routine' })
  const middle = async (of: typeof title) => { const b = (await of.boundingBox())!; return b.y + b.height / 2 }
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.evaluate(() => { location.hash = '#/home?settings=routine' })
  await expect(parts).toBeVisible()
  await expect.poll(async () => Math.abs(await middle(parts) - await middle(title))).toBeLessThan(3)
  const right = async (of: typeof title) => { const b = (await of.boundingBox())!; return b.x + b.width }
  expect(Math.abs(await right(parts) - await right(windowOf(app).locator('.set-group').first()))).toBeLessThan(2)
  await app.setViewportSize({ width: 390, height: 800 })
  // Settings is a page there, and its header has the name.
  const page = app.getByRole('group', { name: 'Part of the routine' }), head = app.locator('.page-head')
  await expect(title).toBeHidden()
  await expect.poll(async () => { const h = (await head.boundingBox())!; return (await page.boundingBox())!.y - (h.y + h.height) }).toBeGreaterThanOrEqual(0)
})

test('on a narrow screen each section is a page of its own', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 })
  await app.evaluate(() => { location.hash = '#/settings' })
  const nav = app.getByRole('navigation', { name: 'Settings sections' })
  await expect(nav.getByRole('link')).toHaveCount(15)
  await shot(app, 'list-390')
  await nav.getByRole('link', { name: 'Routine' }).click()
  await expect(app).toHaveURL(/#\/settings\/routine$/)
  await app.getByRole('button', { name: 'Journal', exact: true }).click()
  await expect(app.getByRole('switch', { name: 'Daily reminder' })).toBeVisible()
  // With room again it is the window, at the same place.
  await app.setViewportSize({ width: 1280, height: 800 })
  await expect(windowOf(app).getByRole('switch', { name: 'Daily reminder' })).toBeVisible()
  await app.setViewportSize({ width: 390, height: 844 })
  await expect(app).toHaveURL(/#\/settings\/routine\/journal$/)
})

test('pointing at a key says what it does, once for each way to press it', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.evaluate(() => { location.hash = '#/settings/shortcuts' })
  await app.locator('.kb-key', { hasText: /^R$/ }).hover()
  const tip = app.locator('.kb-tip'), ways = tip.locator('.kb-tip-way')
  await expect(ways).toHaveCount(2)
  await expect(ways.first().locator('.kb-tip-use', { hasText: 'Reply' })).toHaveText('GmailReply')
  await expect(ways.first().locator('.kb-tip-use', { hasText: 'Change its title' })).toHaveText('Open docChange its title')
  await app.waitForTimeout(300)
  await shot(app, 'key')
})

test('how every section looks', async ({ app }) => {
  test.skip(!process.env.SHOTS_DIR, 'Only for looking at')
  for (const [w, h] of [[1280, 800], [390, 844]]) for (const colorScheme of ['light', 'dark'] as const) {
    await app.setViewportSize({ width: w, height: h })
    await app.emulateMedia({ colorScheme })
    for (const id of ['account', 'appearance', 'notifications', 'shortcuts', 'workspace', 'modules', 'routine/day', 'routine/planning', 'routine/journal', 'routine/timer', 'docs', 'connections', 'agents', 'backup', 'storage', 'trash']) {
      await app.evaluate(place => { location.hash = `#/settings/${place}` }, id)
      await expect(app.locator('.set-section')).toHaveCount(1)
      await app.waitForTimeout(250)
      await shot(app, `${id.replace('/', '-')}-${w}-${colorScheme}`)
    }
  }
})
