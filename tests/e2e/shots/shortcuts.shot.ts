import { test } from '../support/fixtures'
import type { Page } from '@playwright/test'

const DIR = process.env.SHOTS_DIR ?? 'build/test-results/shots'
const go = async (page: Page, hash: string) => { await page.evaluate(h => { location.hash = h }, hash) }
const chord = async (page: Page, ...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }

test('shortcuts: settings, lists and conflicts', async ({ app }) => {
  test.setTimeout(120_000)
  const shot = async (name: string) => { await app.waitForTimeout(500); await app.screenshot({ path: `${DIR}/${name}.png` }) }
  for (const theme of ['light', 'dark']) {
    await go(app, '#/settings/appearance')
    await app.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click()
    await app.setViewportSize({ width: 1280, height: 860 })
    await go(app, '#/settings/shortcuts')
    await shot(`settings-${theme}`)
    await app.locator('.kb').getByRole('button', { name: 'After C' }).click()
    await app.locator('.kb-key', { hasText: /^M$/ }).hover()
    await shot(`keyboard-${theme}`)
    await app.getByRole('button', { name: 'Change C then N for “New note”' }).click()
    await shot(`listening-${theme}`)
    await chord(app, 'c', 'd')
    await shot(`conflict-${theme}`)
    await app.keyboard.press('Escape')
    await app.setViewportSize({ width: 390, height: 844 })
    await shot(`settings-narrow-${theme}`)
    await app.keyboard.press('Alt+n')
    await shot(`create-narrow-${theme}`)
    await app.keyboard.press('Escape')
    await app.setViewportSize({ width: 1280, height: 860 })
    await go(app, '#/home')
    await app.keyboard.press('Alt+n')
    await shot(`create-${theme}`)
    await app.keyboard.press('Escape')
    await app.keyboard.press('?')
    await shot(`all-${theme}`)
    await app.keyboard.press('Escape')
    await app.keyboard.press('Control+k')
    await shot(`search-${theme}`)
    await app.keyboard.press('Escape')
  }
})
