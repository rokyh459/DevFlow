import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/**
 * Nothing comes and goes when a database page is reloaded or gone back to. A stand-in for the helper answers after as
 * long as the real one takes, and what is on screen is read in every frame.
 */
async function helper(page: Page) {
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    const table = (i: number) => ({
      schema: 'public', name: `table_${i}`, kind: 'table', rows: 3, size: 1, comment: '',
      columns: [{ name: 'id', type: 'int8', nullable: false, primary: true }, ...['name', 'state', 'note'].map(name => ({ name, type: 'text', nullable: true, primary: false })), { name: 'parent_id', type: 'int8', nullable: true, primary: false }],
      foreignKeys: i ? [{ name: `fk_${i}`, columns: ['parent_id'], schema: 'public', table: `table_${Math.floor((i - 1) / 4)}`, targets: ['id'] }] : [], indexes: [], uniques: [],
    })
    const schema = Array.from({ length: 60 }, (_, i) => table(i))
    const servers = [1, 2, 3].map(n => ({ engine: 'postgres', host: '127.0.0.1', port: 5400 + n, version: '17', label: `shop-${n}`, source: 'docker', container: `shop-${n}`, running: n < 3, user: 'app', password: 'x', database: 'shop' }))
    const answers: Record<string, [ms: number, answer: unknown]> = {
      secretKey: [60, { key: btoa('k'.repeat(32)) }],
      ping: [150, { version: '0.7.0', engines: ['mysql', 'mariadb', 'postgres', 'sqlite', 'mongodb', 'redis', 's3'] }], discover: [450, { servers }], test: [150, { version: '17.1' }],
      databases: [120, { databases: [{ name: 'shop', size: 1, tables: 60, encoding: 'UTF8', system: false }] }], tables: [200, { tables: schema }], schema: [350, { tables: schema }],
    }
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      if (message.type !== 'devflow:db') return send(message, ...rest)
      const [ms, result] = answers[message.request.op] ?? [100, {}]
      return new Promise(done => setTimeout(done, ms, { ok: true, result }))
    }
    /** What a person sees, each time it changes: the page's words, and how much of the diagram is something. */
    ;(window as any).__watch = () => {
      const seen: string[] = [], t0 = performance.now()
      const probe = new OffscreenCanvas(48, 32).getContext('2d', { willReadFrequently: true })!
      const look = () => {
        if (!(window as any).__watching) return
        const top = document.getElementById('snapshot') ?? document.getElementById('root'), main = top?.querySelector<HTMLElement>('.main-inner')
        let line = 'hidden'
        if (document.documentElement.style.visibility !== 'hidden') {
          const words = [...main?.querySelectorAll<HTMLElement>('h1, h2, h3, p, .db-state, .db-card-foot, li') ?? []].filter(el => getComputedStyle(el).opacity !== '0').map(el => el.textContent!.trim()).filter(Boolean)
          line = words.join(' | ') || 'empty'
          const canvas = main?.querySelector<HTMLCanvasElement>('.db-diagram > canvas')
          if (canvas?.width) {
            probe.drawImage(canvas, 0, 0, 48, 32)
            const d = probe.getImageData(0, 0, 48, 32).data, at = (i: number) => `${d[i]},${d[i + 1]},${d[i + 2]}`, empty = at(0)
            let full = 0
            for (let i = 0; i < d.length; i += 4) if (at(i) !== empty) full++
            // The picture has what it showed as its background.
            line += ` | drawn ${full > 40 || canvas.style.background.includes('data:image') ? 'yes' : 'no'}`
          }
        }
        if (line !== 'hidden' && seen.at(-1)?.replace(/^\d+ms /, '') !== line) seen.push(`${Math.round(performance.now() - t0)}ms ${line}`)
        requestAnimationFrame(look)
      }
      ;(window as any).__watching = true
      ;(window as any).__seen = seen
      requestAnimationFrame(look)
    }
    ;(window as any).__watch()
  })
}
const seen = (page: Page) => page.evaluate(() => ((window as any).__seen as string[]).map(l => l.replace(/^\d+ms /, '')))
const log = async (page: Page, name: string) => { if (process.env.FRAMES) console.log(name + '\n  ' + (await page.evaluate(() => (window as any).__seen as string[])).map(l => l.slice(0, 220)).join('\n  ')) }

test('database pages show the same thing in every frame of a reload', async ({ app: page }) => {
  await helper(page)
  await page.evaluate(() => { location.hash = '#/databases' })
  await page.reload()
  await expect(page.locator('.db-state.green')).toHaveText(['1 database', '1 database'])
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as { id: string }[])[0].id)
  const off: string[] = []
  for (const [path, there] of [['databases', '.db-card'], [`databases/${id}`, '.dbx-main'], [`databases/${id}?db=shop`, '.dbx-main'], [`databases/${id}?db=shop&tab=diagram`, '.db-diagram']]) {
    await page.evaluate(h => { location.hash = h }, `#/${path}`)
    await page.locator(there).first().waitFor()
    await page.waitForTimeout(1500)
    const before = await page.screenshot()
    await page.reload()
    await page.waitForTimeout(2500)
    if (process.env.OUT) { const { writeFileSync } = await import('node:fs'), n = path.replace(/\W+/g, '-').slice(-12); writeFileSync(`${process.env.OUT}/rl-${n}-a.png`, before); await page.screenshot({ path: `${process.env.OUT}/rl-${n}-b.png` }) }
    await log(page, `reload ${path}`)
    const states = await seen(page)
    if (states.length !== 1) off.push(`${path}: ${states.length} states`)
    if (path.endsWith('diagram')) expect(states.at(-1)).toContain('drawn yes')
  }
  expect(off).toEqual([])
})

test('going back to the databases shows them at once', async ({ app: page }) => {
  await helper(page)
  await page.evaluate(() => { location.hash = '#/databases' })
  await page.reload()
  await expect(page.locator('.db-state.green')).toHaveText(['1 database', '1 database'])
  await page.evaluate(() => { location.hash = '#/snippets' })
  await page.waitForTimeout(800)
  await page.evaluate(() => { location.hash = '#/databases'; (window as any).__seen.length = 0 })
  await page.waitForTimeout(1500)
  await log(page, 'back')
  const states = (await seen(page)).filter(s => s.startsWith('Databases'))
  expect(states).toHaveLength(1)
  expect(states[0]).toContain('1 database')
})

test('the diagram never goes empty or patchy while it is zoomed or changed', async ({ app: page }) => {
  await helper(page)
  await page.evaluate(() => { location.hash = '#/databases' })
  await page.reload()
  await expect(page.locator('.db-state.green')).toHaveText(['1 database', '1 database'])
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as { id: string }[])[0].id)
  await page.evaluate(id => { location.hash = `#/databases/${id}?db=shop&tab=diagram` }, id)
  await page.locator('.db-diagram').waitFor()
  await page.waitForTimeout(1500)
  // A flicker is a frame that differs from the one before it and the one after, which are alike.
  const watch = (what: string) => page.evaluate(async what => {
    const canvas = document.querySelector<HTMLCanvasElement>('.db-diagram > canvas')!, r = canvas.getBoundingClientRect(), W = 96, H = 64
    const probe = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!
    const frames: Uint8ClampedArray[] = [], from = performance.now()
    const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }))
    if (what === 'theme') document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    let n = 0
    while (performance.now() - from < 1600) {
      if (what === 'select' && n === 10) document.querySelector<HTMLElement>('.db-dia-side header button')!.click()
      if (what === 'zoom' && n < 70) wheel(n < 35 ? -12 : 12)
      n++
      await new Promise(requestAnimationFrame)
      probe.drawImage(canvas, 0, 0, W, H)
      frames.push(probe.getImageData(0, 0, W, H).data)
    }
    const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]); return d / (a.length / 4) }
    const steps = frames.slice(1).map((f, i) => apart(f, frames[i]))
    return { frames: frames.length, most: +Math.max(...steps).toFixed(1), changes: steps.filter(s => s > 0.05).length, blinks: frames.slice(2).filter((f, i) => { const back = apart(f, frames[i]), out = Math.min(apart(frames[i + 1], f), apart(frames[i + 1], frames[i])); return out > 0.6 && out > back * 3 }).length }
  }, what)
  const zoom = await watch('zoom'), theme = await watch('theme')
  await page.waitForTimeout(600)
  const picked = page.locator('.db-dia-side')
  await page.locator('.db-diagram').getByRole('button', { name: 'Tables' }).click()
  await page.getByLabel('Find a table').fill('table_3')
  await page.keyboard.press('Enter')
  await expect(picked).toBeVisible()
  await page.waitForTimeout(600)
  const out = { zoom, theme, select: await watch('select') }
  if (process.env.FRAMES) console.log(JSON.stringify(out))
  expect(out.zoom.blinks + out.theme.blinks + out.select.blinks).toBe(0)
  // A change comes in one go, not tile by tile.
  expect(out.theme.changes).toBeLessThanOrEqual(2)
  expect(out.select.changes).toBeGreaterThan(0)
  expect(out.select.changes).toBeLessThanOrEqual(2)
})
