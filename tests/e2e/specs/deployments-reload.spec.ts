import type { Page } from '@playwright/test'
import { expect, signIn, test } from '../support/fixtures'
import { go, MASTER, setUp } from '../support/passwords'
import { seed } from '../support/seed'

/** What is on screen in every frame of a reload: each card of the tab, with where it is and what it says. */
const watch = (page: Page) => page.addInitScript(() => {
  const seen: string[] = []
  Object.assign(window, { __seen: seen })
  const look = () => {
    requestAnimationFrame(look)
    if (document.documentElement.style.visibility === 'hidden') return
    const top = document.getElementById('snapshot') ?? document.getElementById('root')
    const line = [...top?.querySelectorAll<HTMLElement>('.main-inner :is(.env-card, .deploy-bar, .deploy-none, .home-grid .card, .deploy-side)') ?? []].map(el => {
      const r = el.getBoundingClientRect(), text = [...el.querySelectorAll<HTMLElement>('h2, h3, .card-title')].filter(t => getComputedStyle(t).visibility !== 'hidden' && !t.closest('.skel'))
      return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} ${text.map(t => t.textContent).join('/')}`
    }).join(' | ') || 'empty'
    if (seen.at(-1) !== line) seen.push(line)
  }
  requestAnimationFrame(look)
})
async function frames(page: Page) {
  await page.reload()
  await expect(page.locator('#snapshot')).toHaveCount(0)
  await page.waitForTimeout(700)
  return page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)
}

/** The tab row in every frame it is seen: where each tab is, without the page's own way in. */
const watchTabs = (page: Page) => page.addInitScript(() => {
  const seen: string[] = []
  Object.assign(window, { __tabs: seen })
  const look = () => {
    requestAnimationFrame(look)
    const nav = document.querySelector<HTMLElement>('#root .tab-nav'), tab = nav?.querySelector('a')
    if (!nav || !tab || getComputedStyle(tab).visibility === 'hidden') return
    const line = [...nav.querySelectorAll<HTMLElement>('a[data-tab]')].map(a => `${a.textContent}@${a.offsetLeft}`).join(' ')
    if (seen.at(-1) !== line) seen.push(line)
  }
  requestAnimationFrame(look)
})

test('the tabs of a project are where they stay, and nothing lies over them while the page scrolls', async ({ blank: page, github, extensionId }) => {
  await watchTabs(page)
  await seed(github)
  await signIn(page, extensionId)
  const nav = page.getByRole('navigation', { name: 'Project' }), tabs = () => page.evaluate(() => (window as unknown as { __tabs: string[] }).__tabs)
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await expect(nav.locator('.tab-count').first()).toBeVisible()
  await page.waitForTimeout(700)
  const first = await tabs()
  expect(first, first.join('\n')).toHaveLength(1)
  await page.evaluate(() => { location.hash = '#/home' })
  await expect(nav).toHaveCount(0)
  await page.goBack()
  await expect(nav).toBeVisible()
  await page.waitForTimeout(700)
  expect(await tabs()).toHaveLength(1)

  // What fades the page under the header starts where the header ends, wherever the page is, in the very same frame.
  const gaps = await page.evaluate(() => [0, 7, 20, 300, 12, 0].map(top => {
    document.getElementById('main')!.scrollTop = top
    const head = document.querySelector<HTMLElement>('.page-top')!, fade = getComputedStyle(head, '::after')
    return parseFloat(fade.top) - head.clientHeight
  }))
  expect(gaps).toEqual([0, 0, 0, 0, 0, 0])
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.main > .scroll-area-glass')!, '::before').content)).toBe('none')
})

test('a reload of Deployments shows the same in every frame', async ({ blank: page, github, extensionId }) => {
  test.slow()
  await watch(page)
  await seed(github)
  await signIn(page, extensionId)
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Deployments' }).click()
  await expect(page.getByRole('button', { name: 'Set a master password' })).toBeVisible()
  const tab = new URL(page.url()).hash.slice(2)
  // Nothing runs here: what is shown while that is read has the same shape.
  const came = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.filter(l => l.includes(' Production')))
  expect(came.map(l => l.replace(/ \| \d+,\d+ \d+x\d+ [^|]*$/, '').split(' | ')[0])).toEqual(came.map(() => expect.stringMatching(/x77 *$/)))
  const fresh = await frames(page)
  expect(fresh, fresh.join('\n')).toHaveLength(1)
  expect(fresh[0]).toContain('Credentials/No credentials yet')

  await setUp(page)
  await go(page, tab)
  await page.locator('.pw').getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Key', exact: true }).click()
  await page.getByRole('dialog', { name: 'New key' }).getByLabel('Name', { exact: true }).fill('HUSH_KEY')
  await page.getByRole('dialog', { name: 'New key' }).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('key-row')).toBeVisible()
  // Open, it is locked by the reload: once, from the card as it was, without what is in it, to the locked one.
  const first = await frames(page)
  expect(first.length, first.join('\n')).toBeLessThanOrEqual(2)
  // Nothing moves, nor changes its size.
  const boxes = (line: string) => line.split(' | ').map(b => b.split(' ').slice(0, 2).join(' '))
  expect(boxes(first.at(-1)!)).toEqual(boxes(first[0]))
  expect(first[0]).toContain('Credentials')
  expect(await page.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))).not.toContain('HUSH_KEY')
  await expect(page.getByText('Locked', { exact: true })).toBeVisible()
  const locked = await frames(page)
  expect(locked, locked.join('\n')).toHaveLength(1)

  await page.getByRole('button', { name: 'Unlock' }).click()
  const form = page.getByRole('dialog', { name: 'Unlock Passwords' })
  await form.getByLabel('Master password').fill(MASTER)
  await form.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByTestId('key-row')).toBeVisible()
})

test('a page that was scrolled is there in every frame of a reload', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 520 })
  await page.addInitScript(() => {
    const seen: number[] = []
    Object.assign(window, { __at: seen })
    // Last in its frame, so it reads what is painted: asked for after everything else has asked for theirs.
    const look = () => {
      setTimeout(() => requestAnimationFrame(look))
      const top = document.getElementById('snapshot') ?? document.getElementById('root'), at = top?.querySelector('.main-inner')?.scrollTop
      if (document.documentElement.style.visibility !== 'hidden' && at !== undefined && seen.at(-1) !== at) seen.push(at)
    }
    const start = new MutationObserver(() => { if (document.getElementById('snapshot')) { start.disconnect(); requestAnimationFrame(look) } })
    start.observe(document, { childList: true, subtree: true })
  })
  await seed(github)
  await signIn(page, extensionId)
  await page.locator('.home-project', { hasText: 'Relay' }).getByRole('link').click()
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Deployments' }).click()
  await expect(page.getByRole('button', { name: 'Set a master password' })).toBeVisible()
  await page.waitForTimeout(700)
  const end = await page.evaluate(() => { const main = document.getElementById('main')!; main.scrollTop = main.scrollHeight; return main.scrollTop })
  expect(end).toBeGreaterThan(100)
  for (let i = 0; i < 2; i++) {
    await page.reload()
    await expect(page.locator('#snapshot')).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => (window as unknown as { __at: number[] }).__at)).toEqual([end])
  }
})
