import { mkdirSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { erdBlocks } from '@devflow/core/erd/block'
import { expect } from './fixtures'

/** With OUT=<dir> each step is also kept as pictures, in both themes and at both sizes. */
export const OUT = process.env.OUT

export async function shoot(page: Page, name: string, wide = true) {
  if (!OUT) return
  mkdirSync(OUT, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => { localStorage.setItem('devflow-theme', t); document.documentElement.dataset.theme = t }, theme)
    for (const width of wide ? [1280, 390] : [1280]) { await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png` }) }
    await page.setViewportSize({ width: 1280, height: 800 })
  }
  await page.waitForTimeout(300)
}
export const code = (page: Page) => page.locator('.erd-page .erd-code .cm-content')
export const text = (page: Page) => code(page).evaluate(el => [...el.querySelectorAll('.cm-line')].map(l => l.textContent).join('\n'))

/** The diagram as it is stored in the doc: the nth of the doc that is open. */
export const stored = async (page: Page, nth = 0) => {
  const doc = await page.evaluate(() => new Promise<any>((ok, no) => {
    const id = location.hash.split('/').pop()!.split('?')[0]
    indexedDB.databases().then(async all => {
      for (const { name } of all) {
        const doc = await new Promise<any>(done => { const r = indexedDB.open(name!); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) { d.close(); return done(null) } const q = d.transaction('docs').objectStore('docs').get(id); q.onsuccess = () => { d.close(); done(q.result) } } })
        if (doc) return ok(doc)
      }
      ok(null)
    }, no)
  }))
  const block = erdBlocks(doc.body)[nth]
  return { id: doc.id as string, body: doc.body as string, format: doc.format as string, text: block?.text, places: block?.places ?? {} }
}
export const prose = (page: Page) => page.locator('#root .ProseMirror').first()

/** A blank doc, with an ER diagram put in from its "/" menu. */
export async function create(page: Page, from: 'example' | 'empty') {
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await page.getByLabel('Name of the new doc').fill('Shop')
  // It is a block of a doc, not a kind of doc.
  await page.getByRole('combobox', { name: 'Format' }).click()
  await expect(page.getByRole('option', { name: /Web page/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /ER diagram/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Template:/ }).click(); await page.waitForTimeout(500)
  await expect(page.locator('[data-template="erd"]')).toHaveCount(0)
  await page.locator('[data-template="blank"]').click()
  await page.getByRole('button', { name: 'Create doc' }).click()
  await insert(page)
  if (from === 'example') await page.getByRole('button', { name: 'Start from an example' }).click()
}

export async function insert(page: Page, name = '') {
  // Under what is there: a click on a diagram opens it.
  await prose(page).locator('> p').last().click()
  await page.keyboard.type('/erd', { delay: 40 })
  const item = page.getByRole('option', { name: /ER diagram/ })
  await expect(item).toBeVisible()
  if (!name) await shoot(page, 'slash', false)
  await page.keyboard.press('Enter')
  await expect(page.locator('.erd')).toBeVisible()
}
export const done = async (page: Page) => { await page.getByRole('button', { name: 'Done' }).click(); await expect(page.locator('.erd-page')).toHaveCount(0) }
export const open = (page: Page, nth = 0) => page.locator('#root').getByRole('button', { name: 'Change the ER diagram' }).nth(nth).click()
export const drawn = (page: Page) => page.waitForFunction(() => !document.getElementById('snapshot') && document.querySelector('.erd .db-diagram') && !document.querySelector('.db-dia-busy'), null, { timeout: 20_000 })
