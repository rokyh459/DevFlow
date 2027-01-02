import { expect, PORT, test } from '../support/fixtures'

test('requests and problems are copied: ticked ones, one that is open, and all of them', async ({ app, context }) => {
  await app.setViewportSize({ width: 533, height: 900 })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const site = await context.newPage(), at = `http://127.0.0.1:${PORT}/`
  await site.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  const row = app.locator('.ins-row'), bar = app.getByRole('toolbar', { name: 'Selected rows' }), win = app.locator('.win:not([inert])')
  const copied = async (said: RegExp, ...has: string[]) => {
    await expect(app.getByText(said).last()).toBeVisible()
    const text = await app.evaluate(() => navigator.clipboard.readText())
    for (const part of has) expect(text).toContain(part)
    await app.evaluate(() => navigator.clipboard.writeText(''))
  }
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) { await app.bringToFront(); await app.waitForTimeout(600); await app.screenshot({ path: `${process.env.SHOTS_DIR}/copy-${name}.png` }) } }
  await expect(app.getByRole('navigation', { name: 'Inspect' })).toBeVisible()
  await site.evaluate(() => fetch('/user?token=s3cret').then(() => {}))

  await app.bringToFront() // Chrome slows down a tab that is behind another
  await row.first().getByRole('checkbox').check()
  await shot('requests')
  await bar.getByRole('button', { name: 'Copy' }).click()
  await copied(/requests? copied/, `Page: <${at}>`, '/user')
  await expect(bar).toHaveCount(0)
  await app.getByRole('button', { name: 'More', exact: true }).click()
  await app.getByRole('menuitem', { name: 'Copy all requests' }).click()
  await copied(/requests? copied/, '/user')
  await app.getByRole('combobox', { name: 'Group by' }).click()
  await app.getByRole('option', { name: 'One by one' }).click()
  await row.getByRole('button', { name: /\/user/ }).first().click()
  await win.getByRole('button', { name: 'Copy', exact: true }).click()
  await copied(/1 request copied/, '/user')
  await shot('window')
  await win.getByRole('button', { name: 'Close' }).click()

  await app.getByRole('link', { name: 'Check' }).click()
  await app.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(row.first()).toBeVisible({ timeout: 30_000 })
  const name = await row.first().locator('.ins-name').innerText()
  await row.first().getByRole('button').first().click()
  await shot('check')
  await row.first().getByRole('button', { name: 'Copy' }).click()
  await copied(/1 problem copied/, `Page: <${at}>`)
  await row.first().getByRole('checkbox').check()
  await row.nth(1).getByRole('checkbox').check()
  await bar.getByRole('button', { name: 'Copy' }).click()
  await copied(/2 problems copied/, `- [ ] ${name}`)
  await app.getByRole('button', { name: 'More', exact: true }).click()
  await app.getByRole('menuitem', { name: 'Copy all problems' }).click()
  await copied(/problems copied/, `### ${name}`)
})
