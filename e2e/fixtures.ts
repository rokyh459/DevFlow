import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Loads dist-extension unpacked in Chromium (branded Chrome no longer allows --load-extension).
 * Set DEVFLOW_CHROMIUM to use a specific build; otherwise Playwright's own Chromium is used,
 * falling back to a cached one.
 */
function chromiumPath() {
  if (process.env.DEVFLOW_CHROMIUM) return process.env.DEVFLOW_CHROMIUM
  const cache = join(homedir(), '.cache/ms-playwright')
  for (const rev of ['1255', '1248', '1243']) {
    const p = join(cache, `chromium-${rev}/chrome-linux64/chrome`)
    if (existsSync(p)) return p
  }
  return undefined
}

export const test = base.extend<{ context: BrowserContext; extensionId: string; app: Page }>({
  context: async ({}, use) => {
    const ext = resolve('dist-extension')
    const executablePath = chromiumPath()
    const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'devflow-e2e-')), {
      executablePath,
      // The default headless shell can't load extensions; full Chromium in new headless mode can.
      channel: executablePath ? undefined : 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    })
    await use(context)
    await context.close()
  },
  extensionId: async ({ context }, use) => {
    let [worker] = context.serviceWorkers()
    worker ??= await context.waitForEvent('serviceworker')
    await use(new URL(worker.url()).host)
  },
  app: async ({ context, extensionId }, use) => {
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await page.goto(`chrome-extension://${extensionId}/index.html#/today`)
    await page.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
    await use(page)
    if (errors.filter(e => !/github\.com\/.*\.png|Failed to load resource/.test(e)).length) throw new Error(`Page errors:\n${errors.join('\n')}`)
  },
})

export const expect = test.expect
