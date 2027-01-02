import type { Page } from '@playwright/test'
import { expect, extensionIdOf, launch, signIn, test } from '../support/fixtures'

/* Two real browsers with the built extension and one backup: what is done in one is seen in the other. */

const sync = (page: Page) => page.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now' }))
const note = async (page: Page, text: string) => {
  await page.getByRole('link', { name: 'Notes' }).first().click()
  await page.locator('.note-rich [aria-label="Note"]').click()
  await page.keyboard.type(text); await page.keyboard.press('ControlOrMeta+Enter')
  await expect(page.locator('.item-card.note').filter({ hasText: text })).toHaveCount(1)
}

test('notes written in two browsers are in both, and one changed in one is changed in the other', async ({ app: one }) => {
  test.setTimeout(120_000)
  const browser = await launch()
  try {
    browser.setDefaultTimeout(10_000)
    const two = await browser.newPage()
    await signIn(two, await extensionIdOf(browser))
    await note(one, 'Written in one')
    await note(two, 'Written in two')
    // Twice each, as the first one hears of the second only then.
    for (const page of [one, two, one]) await sync(page)
    for (const page of [one, two]) for (const text of ['Written in one', 'Written in two']) {
      await expect(page.locator('.item-card.note').filter({ hasText: text })).toHaveCount(1, { timeout: 20_000 })
    }

    await one.locator('.item-card.note').filter({ hasText: 'Written in two' }).click()
    await one.locator('.note-window .ProseMirror').click()
    await one.keyboard.press('ControlOrMeta+End'); await one.keyboard.type(' and changed in one')
    await expect(one.locator('.item-card.note').filter({ hasText: 'changed in one' })).toHaveCount(1)
    for (const page of [one, two]) await sync(page)
    await expect(two.locator('.item-card.note').filter({ hasText: 'Written in two and changed in one' })).toHaveCount(1, { timeout: 20_000 })
    // Nothing asks anything.
    for (const page of [one, two]) await expect(page.getByText('Changed in two places')).toHaveCount(0)
  } finally { await browser.close() }
})
