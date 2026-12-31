import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { expect, settled, test } from '../support/fixtures'

/**
 * Not a test: databases, caches and object storage against throwaway servers on this computer, for looking at, and how
 * many frames a second the diagram keeps. SHOTS=1 OUT=<dir> npx playwright test databases. Chrome can't reach the
 * native helper from a throwaway profile, so requests go straight to the helper's own code
 * (packages/devflow-chrome-mcp/src/db). Only containers named devflow-test-* are shown to the page.
 */
const OUT = process.env.OUT ?? 'build/test-results/databases'

async function helper(page: Page, extensionId: string, path = 'databases') {
  mkdirSync(OUT, { recursive: true })
  const { handleDb, closeAll } = await import(pathToFileURL(resolve('packages/devflow-chrome-mcp/src/db/index.js')).href)
  await page.exposeFunction('__devflowDb', async (request: { op: string }) => {
    // As text: Playwright takes seconds to hand over a big object, which the helper doesn't.
    const asked = Date.now()
    try {
      const result = await handleDb(request)
      if (process.env.TIMES) console.log(`${new Date().toISOString().slice(17, 23)} ${request.op} ${(request as any).database ?? ''} ${Date.now() - asked} ms`)
      if (request.op === 'discover') result.servers = result.servers.filter((s: { container?: string }) => s.container?.startsWith('devflow-test-'))
      return JSON.stringify({ ok: true, result: request.op === 'ping' ? { version: '0.5.0', engines: ['mysql', 'mariadb', 'postgres', 'mongodb', 'sqlite', 'redis', 's3'] } : result })
    } catch (e) { return JSON.stringify({ ok: true, failure: { message: (e as Error).message, code: 'failed' } }) }
  })
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message?.type === 'devflow:db' ? (window as any).__devflowDb(message.request).then(JSON.parse) : send(message, ...rest)
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`chrome-extension://${extensionId}/index.html#/${path}`)
  await page.reload()
  await expect(page.locator('.db-card .db-state.green').first()).toBeVisible({ timeout: 30_000 })
  const go = async (to: string) => { await page.evaluate(h => { location.hash = h }, `#/${to}`); await page.waitForTimeout(900) }
  const ids = await page.evaluate(async () => Object.fromEntries(((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).map(s => [s.engine, s.id])))
  const shoot = async (name: string, wide = true) => {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { localStorage.setItem('devflow-theme', t); document.documentElement.dataset.theme = t }, theme)
      for (const width of wide ? [1280, 390] : [1280]) {
        await page.setViewportSize({ width, height: 800 })
        await page.waitForTimeout(450)
        await page.screenshot({ path: `${OUT}/${name}-${theme}-${width}.png` })
      }
      await page.setViewportSize({ width: 1280, height: 800 })
    }
  }
  return { go, ids, shoot, closeAll }
}

test('databases: overview and SQL', async ({ app: page, extensionId }) => {
  test.setTimeout(120_000)
  const { go, ids, shoot, closeAll } = await helper(page, extensionId)
  await page.waitForTimeout(1200)
  await shoot('overview')
  await page.getByRole('button', { name: /Actions for devflow-test-pg|Actions for .*pg/i }).first().click()
  await page.getByRole('menuitem', { name: 'View credentials' }).click()
  await settled(page)
  await shoot('credentials')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Add database' }).first().click()
  await settled(page)
  await shoot('connect')
  await page.keyboard.press('Escape')
  await go(`databases/${ids.postgres}?db=store`); await shoot('tables')
  await go(`databases/${ids.postgres}?db=store&schema=public&table=customers`)
  await page.getByRole('button', { name: 'Filter', exact: true }).click(); await shoot('rows')
  await go(`databases/${ids.postgres}?db=store&schema=public&table=orders&tab=structure`); await shoot('structure')
  await go(`databases/${ids.postgres}?db=store&tab=sql`)
  await page.locator('.cm-content').click()
  await page.keyboard.type('SELECT country, count(*) FROM customers GROUP BY 1;')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.db-result')).toBeVisible(); await shoot('sql')
  await go(`databases/${ids.postgres}?tab=activity`); await shoot('activity')
  await go(`databases/${ids.postgres}?tab=users`); await shoot('users', false)
  await go(`databases/${ids.postgres}?db=store&tab=objects`); await shoot('code', false)
  await go(`databases/${ids.postgres}?db=store`)
  await page.getByRole('button', { name: 'New table' }).click(); await settled(page); await page.waitForTimeout(500); await shoot('new-table')
  closeAll()
})

test('databases: mongo, caches and storage', async ({ app: page, extensionId }) => {
  test.setTimeout(120_000)
  const { go, ids, shoot, closeAll } = await helper(page, extensionId)
  await page.waitForTimeout(500)
  await go(`databases/${ids.mongodb}?db=crm&table=contacts`); await shoot('mongo')
  await go('caches'); await shoot('caches', false)
  await go(`caches/${ids.redis}?key=user:1`); await shoot('redis')
  await go(`caches/${ids.redis}?key=app:config`); await shoot('redis-json', false)
  await go(`caches/${ids.redis}?tab=console`)
  await page.getByRole('textbox', { name: 'Command' }).fill('HGETALL user:1'); await page.keyboard.press('Enter'); await page.waitForTimeout(300); await shoot('redis-console', false)
  await go(`caches/${ids.redis}?tab=server`); await shoot('redis-server')
  await go(`storage/${ids.s3}`); await shoot('buckets', false)
  await go(`storage/${ids.s3}?bucket=uploads`); await shoot('bucket')
  await page.locator('input[type=file]').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(20 * 1024 * 1024, 7) })
  await expect(page.getByRole('button', { name: 'big.bin', exact: true })).toBeVisible({ timeout: 20_000 })
  await go(`storage/${ids.s3}?bucket=uploads&prefix=avatars/`)
  await page.getByRole('button', { name: 'ada.svg', exact: true }).click(); await settled(page); await page.waitForTimeout(500); await shoot('object')
  closeAll()
})

test('databases: diagram', async ({ app: page, extensionId }) => {
  test.setTimeout(150_000)
  const { go, ids, shoot, closeAll } = await helper(page, extensionId)
  await go(`databases/${ids.postgres}?db=store&tab=diagram`)
  await expect(page.locator('.db-dia-busy')).toHaveCount(0, { timeout: 20_000 }); await page.waitForTimeout(500)
  if (!process.env.GPU) await shoot('diagram')
  await page.getByRole('button', { name: 'Tables', exact: true }).last().click()
  await page.getByLabel('Find a table').fill('orders'); await page.keyboard.press('Enter'); await page.waitForTimeout(600)
  if (!process.env.GPU) await shoot('diagram-table')
  const began = Date.now()
  await go(`databases/${ids.postgres}?db=huge&tab=diagram`)
  // Not `expect`: it walks the page for its accessibility tree, which with 1,500 tables listed takes it 17 seconds.
  await page.waitForFunction(() => document.querySelector('.db-diagram[aria-label="Diagram of huge"]') && !document.querySelector('.db-dia-busy'), null, { timeout: 30_000 })
  console.log(`1,500 tables read, laid out and drawn after ${Date.now() - began} ms`)
  await page.waitForTimeout(800)
  if (!process.env.GPU) await shoot('diagram-huge')
  // What this browser manages with nothing to do but redraw an empty canvas: the most the diagram could reach.
  console.log(await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 700; c.height = 600; c.style.cssText = 'position:fixed;inset:0;z-index:999'; document.body.append(c)
    const x = c.getContext('2d')!, from = performance.now(); let n = 0
    while (performance.now() - from < 2000) { await new Promise(requestAnimationFrame); x.fillStyle = n++ % 2 ? '#000' : '#111'; x.fillRect(0, 0, 700, 600) }
    c.remove()
    const gl = document.createElement('canvas').getContext('webgl'), info = gl?.getExtension('WEBGL_debug_renderer_info')
    return `empty canvas: ${Math.round(n / 2)} fps on ${info && gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)}`
  }))
  for (const start of ['everything', 'names', 'close']) {
    const out = await page.evaluate(async start => {
      const canvas = document.querySelector<HTMLCanvasElement>('.db-diagram > canvas')!, r = canvas.getBoundingClientRect()
      const wheel = (o: WheelEventInit) => canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, ...o }))
      const frame = () => new Promise<number>(requestAnimationFrame)
      canvas.focus(); canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true })); await new Promise(f => setTimeout(f, 700))
      for (let i = 0; i < ({ everything: 0, names: 7, close: 14 } as Record<string, number>)[start]; i++) { wheel({ deltaY: -100, ctrlKey: true }); await frame() }
      await new Promise(f => setTimeout(f, 500))
      const gaps: number[] = [], long: number[] = []
      const watch = new PerformanceObserver(l => l.getEntries().forEach(e => long.push(Math.round(e.duration)))); watch.observe({ entryTypes: ['longtask'] })
      const from = performance.now()
      let last = await frame(), n = 0
      const covered: number[] = []
      const probe = new OffscreenCanvas(40, 40).getContext('2d', { willReadFrequently: true })!
      // Pans round in a circle, zooming in and out as it goes, as a hand on a touchpad would.
      while (performance.now() - from < 4000) {
        n++
        // A path around the middle (cosines add up to nothing), so it stays over the tables; the zoom comes back too.
        const reach = start === 'everything' ? 6 : 20
        wheel({ deltaX: Math.cos(n / 15) * reach, deltaY: Math.cos(n / 7.5) * reach })
        wheel({ deltaY: -Math.cos(n / 20) * 5, ctrlKey: true })
        const now = await frame(); gaps.push(now - last); last = now
        // Now and then: how much of the screen (%) isn't its commonest colour? Frames over nothing would prove nothing.
        if (n % 60 === 0) { probe.drawImage(canvas, 0, 0, 40, 40); const d = probe.getImageData(0, 0, 40, 40).data, tally = new Map<number, number>(); for (let i = 0; i < d.length; i += 4) tally.set(d[i], (tally.get(d[i]) ?? 0) + 1); const [red] = [...tally].sort((a, b) => b[1] - a[1])[0]; let drawn = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - red) > 5) drawn++; covered.push(Math.round(drawn / 16)); last = await frame() }
      }
      watch.disconnect(); gaps.sort((a, b) => a - b)
      return { start, covered, zoom: document.querySelector('.db-dia-zoom > button:not(.btn)')!.textContent, fps: Math.round(1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), p99: +gaps[Math.floor(gaps.length * 0.99)].toFixed(1), worst: +gaps.at(-1)!.toFixed(1), long }
    }, start)
    console.log(JSON.stringify(out))
    await page.screenshot({ path: `${OUT}/diagram-huge-${start}.png` })
  }
  closeAll()
})

test('databases: the lists beside what is open', async ({ app: page, extensionId }) => {
  test.setTimeout(120_000)
  const { go, ids, shoot, closeAll } = await helper(page, extensionId)
  await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Show stopped containers"]')?.click())
  await page.waitForTimeout(6500); await shoot('ui-overview')
  await go(`databases/${ids.postgres}?db=store&schema=public&table=customers`); await shoot('ui-rows')
  await go(`databases/${ids.postgres}?db=store`); await shoot('ui-tables')
  await go(`databases/${ids.postgres}?db=huge&schema=public&table=t_700`); await page.waitForTimeout(800); await shoot('ui-long', false)
  await go(`databases/${ids.postgres}?db=huge&tab=diagram`)
  await page.waitForFunction(() => document.querySelector('.db-diagram') && !document.querySelector('.db-dia-busy'), null, { timeout: 30_000 }); await page.waitForTimeout(1500); await shoot('ui-far', false)
  const at = (await page.locator('.db-diagram > canvas').first().boundingBox())!
  for (let i = 0; i < 4; i++) { await page.locator('.db-dia-zoom').getByRole('button', { name: 'Zoom in' }).click(); await page.waitForTimeout(700); await page.mouse.move(at.x + at.width / 2 + 9, at.y + at.height / 2); await page.waitForTimeout(100); await page.screenshot({ path: `${OUT}/ui-zoom-${i}.png` }) }
  await go(`caches/${ids.redis}?key=user:1`); await shoot('ui-redis', false)
  closeAll()
})

test('databases: a table at every zoom', async ({ app: page, extensionId }) => {
  test.setTimeout(90_000)
  const { go, ids, closeAll } = await helper(page, extensionId)
  await go(`databases/${ids.postgres}?db=store&tab=diagram`)
  await page.waitForTimeout(1200)
  await page.locator('.db-diagram').getByRole('button', { name: 'Tables' }).click()
  await page.getByLabel('Find a table').fill('orders'); await page.keyboard.press('Enter'); await page.waitForTimeout(700); await page.keyboard.press('Escape')
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    for (let i = 0; i < 9; i++) {
      await page.waitForTimeout(500)
      const box = (await page.locator('.db-diagram > canvas').first().boundingBox())!
      await page.screenshot({ path: `${OUT}/step-${theme}-${i}.png`, clip: { x: box.x + box.width / 2 - 260, y: box.y + 60, width: 400, height: 400 } })
      await page.locator('.db-diagram > canvas').first().dispatchEvent('wheel', { deltaY: 138, ctrlKey: true, clientX: box.x + box.width / 2 - 100, clientY: box.y + 200, bubbles: true, cancelable: true })
    }
    const box = (await page.locator('.db-diagram > canvas').first().boundingBox())!
    for (let i = 0; i < 9; i++) await page.locator('.db-diagram > canvas').first().dispatchEvent('wheel', { deltaY: -138, ctrlKey: true, clientX: box.x + box.width / 2 - 100, clientY: box.y + 200, bubbles: true, cancelable: true })
  }
  closeAll()
})
