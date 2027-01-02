import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'
import { enter, fillIn, go, pick, shot, start } from '../support/money'

const d = new Date(), before = new Date(Date.UTC(d.getFullYear(), d.getMonth() - 1, 1)).toISOString().slice(0, 7)

const PAGES = ['expenses', `expenses?month=${before}`, 'expenses/transactions']

/** Some of everything: long names, a month before this one, bills, a limit, a goal and loans. */
async function fill(app: Page) {
  await start(app, '15000')
  await enter(app, [['20000', 'Rent', 'Spent'], ['45000', 'Salary', 'Earned'],
    ['3.50', 'Bus', 'Spent'], ['12', 'Tea', 'Spent'], ['70', 'A long name for something that was bought at the market', 'Spent']])
  await app.getByRole('button', { name: 'The month before' }).click()
  await enter(app, [['19000', 'Rent', 'Spent']])
  await app.getByRole('button', { name: 'This month' }).click()
  await fillIn(app, 'Add a loan', 'New loan', [[/^From/, 'Quentin'], [/^Amount/, '1100']], 'I borrowed')
  await fillIn(app, 'Add a goal', 'New goal', [[/^Name/, 'Laptop'], [/^Amount/, '90000']])
  await fillIn(app, 'Add to Laptop', 'Laptop', [[/^Amount/, '1500']])
  for (let i = 1; i <= 6; i++) await fillIn(app, 'Add a bill or income', 'New bill or income', [[/^Name/, `Bill ${i}`], [/^Amount/, '4']])
  await fillIn(app, 'Add a bill or income', 'New bill or income', [[/^Name/, 'Power'], [/^Amount/, '20000']], 'Income')
  await app.getByRole('button', { name: 'Set a limit', exact: true }).click()
  await pick(app, 'Category', /Food/)
  await app.getByRole('dialog', { name: 'Limit' }).getByRole('textbox', { name: /^At most/ }).fill('300')
  await app.getByRole('dialog', { name: 'Limit' }).getByRole('button', { name: 'Save' }).click()
}

test('Expenses fits any width', async ({ app }) => {
  test.setTimeout(120_000)
  await fill(app)
  for (const page of PAGES) {
    await go(app, page)
    for (const width of [1440, 1280, 1100, 1024, 900, 768, 600, 480, 390, 340]) {
      await app.setViewportSize({ width, height: 900 })
      await app.waitForTimeout(150)
      // Nothing goes out of its card or the page, and no field is too short to read.
      const wrong = await app.evaluate(() => {
        const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter(e => e.offsetWidth), right = (e: Element) => e.getBoundingClientRect().right
        return [
          ...all('.page .card').flatMap(c => [...c.querySelectorAll<HTMLElement>('button, .control, .money-big b, .money-sum span, .money-amount')]
            .filter(e => e.offsetWidth && right(e) > right(c) + 1).map(e => `out of its card: ${e.innerText || e.className}`)),
          ...all(':is(.money-add, .money-filters) > :is(.control, .dropdown-trigger)').filter(e => e.offsetWidth < 104).map(e => `short: ${e.className}`),
          ...all('.page-head button, .money-amount').filter(e => right(e) > innerWidth).map(e => `out of the page: ${e.innerText || e.className}`),
        ]
      })
      expect(wrong, `${page} at ${width}`).toEqual([])
      if (width === 390 || width === 768) await shot(app, `fit-${width}-${page.replace(/\W/g, '-')}`)
    }
  }
})

const PARTS = '.page :is(h1, .card, .row, .btn, .icon-btn, .segmented, .dt-pager, .money-big b, .money-sum, .money-bar, .money-add > *, .money-filters > *)'
const boxes = (app: Page) => app.evaluate(sel => [...document.querySelectorAll(sel)].filter(e => !e.closest('#snapshot')).map(e => {
  const r = e.getBoundingClientRect()
  return `${e.className || e.tagName} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)}`
}), PARTS)

for (const width of [1280, 390]) test(`the skeletons of Expenses are the shape of what comes at ${width}, and keep no names or amounts`, async ({ app }) => {
  test.setTimeout(150_000)
  // While it is held, the database never answers about money.
  await app.addInitScript(() => {
    if (!localStorage.getItem('hold-db')) return
    for (const kind of [IDBObjectStore, IDBIndex] as any[]) for (const ask of ['get', 'getAll', 'openCursor', 'openKeyCursor', 'count', 'getAllKeys', 'getAllRecords']) {
      const real = kind.prototype[ask]
      if (real) kind.prototype[ask] = function (...a: unknown[]) { return /money/i.test((this.objectStore ?? this).name) ? { addEventListener() {}, removeEventListener() {} } : real.apply(this, a) }
    }
  })
  await fill(app)
  await app.setViewportSize({ width, height: 900 })
  for (const page of PAGES) {
    await go(app, page)
    await app.waitForTimeout(400)
    const name = `${page} at ${width}`, picture = (n: number) => shot(app, `bones-${width}-${page.replace(/\W/g, '-')}-${n}`)
    // A reload opens a page where it was scrolled to, which its skeleton can't.
    await app.evaluate(() => { for (const e of document.querySelectorAll('.stage .scroll-area-inner, .stage')) e.scrollTop = 0; localStorage.setItem('hold-db', '1') })
    await app.reload()
    await app.locator('.skel').first().waitFor({ state: 'attached' })
    await app.evaluate(() => document.querySelector('#snapshot')?.remove())
    await app.waitForTimeout(500)
    const before = await boxes(app)
    await picture(1)
    await app.evaluate(() => localStorage.removeItem('hold-db'))
    await app.reload()
    await expect(app.locator('#snapshot')).toHaveCount(0)
    await expect(app.getByTestId('sum').first()).toBeVisible()
    await expect(app.locator('.skel')).toHaveCount(0)
    await app.waitForTimeout(400)
    expect(before.length, name).toBeGreaterThan(8)
    expect.soft(before, name).toEqual(await boxes(app))
    await picture(2)
  }
  const kept = await app.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('devflow-seen:money')).map(([, v]) => v).join())
  expect(kept).toContain('entries')
  for (const secret of ['Salary', 'Quentin', 'Laptop', 'Power', '4500000', '1900000', '110000', '150000']) expect(kept).not.toContain(secret)
})
