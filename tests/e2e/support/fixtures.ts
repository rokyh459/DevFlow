import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { FakeGitHub } from '../../support/fakeGitHub'

/** Remove a test's own folder. The browser and the helper may still be writing in it as they stop, so it is tried for a while. */
export async function remove(dir: string) {
  for (let left = 30; ; left--) try { return rmSync(dir, { recursive: true, force: true }) } catch (e) {
    if (!left) throw e
    await new Promise(r => setTimeout(r, 100))
  }
}

/** The build that talks to the fake GitHub below (npm run build:e2e). */
export const EXTENSION = resolve(process.env.EXTENSION ?? 'build/extension-e2e')
/** The build asks 4599 (FAKE_PORT: from which port, for a second run beside the first). Each worker has a fake GitHub of its own, and its browser is sent there, so several can run at once. */
export const PORT = Number(process.env.FAKE_PORT ?? 4600) + Number(process.env.TEST_PARALLEL_INDEX ?? 0)
/** For a browser a test starts by itself. */
export const TO_FAKE = `--host-resolver-rules=MAP 127.0.0.1:4599 127.0.0.1:${PORT}`

/**
 * Branded Chrome no longer allows --load-extension. Set DEVFLOW_CHROMIUM to use a specific build; otherwise
 * a cached Playwright Chromium is used, or Playwright's own.
 */
export function chromiumPath() {
  if (process.env.DEVFLOW_CHROMIUM) return process.env.DEVFLOW_CHROMIUM
  const cache = join(homedir(), '.cache/ms-playwright')
  for (const rev of ['1255', '1248', '1243']) {
    const p = join(cache, `chromium-${rev}/chrome-linux64/chrome`)
    if (existsSync(p)) return p
  }
  return undefined
}

export function launch(profile = mkdtempSync(join(tmpdir(), 'devflow-e2e-')), env?: Record<string, string>) {
  const executablePath = chromiumPath()
  // Made for one test: it goes with it. /tmp is often in memory, and a few hundred of these fill it.
  const own = arguments[0] === undefined
  return chromium.launchPersistentContext(profile, {
    executablePath,
    // The default headless shell can't load extensions; full Chromium in new headless mode can.
    channel: executablePath ? undefined : 'chromium',
    headless: true, env,
    // GPU=1 draws on the graphics card, for measuring: headless Chrome draws on the processor.
    args: [...(process.env.GPU ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] : []), TO_FAKE, `--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  }).then(context => {
    if (own) context.on('close', () => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
    return context
  })
}

export async function extensionIdOf(context: BrowserContext) {
  let [worker] = context.serviceWorkers()
  worker ??= await context.waitForEvent('serviceworker')
  return new URL(worker.url()).host
}

/** Through the real sign-in screen, with a pasted token. */
export async function signIn(page: Page, id: string) {
  await page.goto(`chrome-extension://${id}/index.html#/home`)
  await page.getByRole('button', { name: 'Use a token instead' }).click()
  await page.getByLabel('GitHub token').fill('ghp_fake')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
}

export const test = base.extend<{ github: FakeGitHub; context: BrowserContext; extensionId: string; blank: Page; app: Page }>({
  github: async ({}, use) => {
    const gh = new FakeGitHub()
    const server = createServer(async (req, res) => {
      // As GitHub's API answers any page; the website needs it, an extension doesn't.
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, Authorization', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' }
      if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return }
      let body = ''
      for await (const chunk of req) body += chunk
      const parsed = !body ? undefined : /json/.test(req.headers['content-type'] ?? '') || body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body))
      const r = await gh.respond(req.method!, req.url!, parsed, String(req.headers.accept ?? ''))
      res.writeHead(r.status, { ...cors, 'Content-Type': r.text !== undefined ? 'text/html' : 'application/json' })
      res.end(r.status === 204 || r.status === 205 ? undefined : r.text !== undefined ? r.text : JSON.stringify(r.body ?? {}))
    })
    await new Promise<void>(ok => server.listen(PORT, '127.0.0.1', ok))
    await use(gh)
    server.closeAllConnections()
    await new Promise(ok => server.close(ok))
  },
  context: async ({ github }, use) => {
    void github
    const context = await launch()
    context.setDefaultTimeout(10_000) // a click that can't happen says so, long before the test runs out
    await use(context)
    await context.close()
  },
  extensionId: async ({ context }, use) => { await use(await extensionIdOf(context)) },
  /** A page that fails the test when anything goes wrong in its console. */
  blank: async ({ context }, use, info) => {
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    await use(page)
    if (info.status !== info.expectedStatus) await page.screenshot({ path: info.outputPath('failed.png') }).catch(() => {})
    const real = errors.filter(e => !/github\.com\/.*\.png|Failed to load resource/.test(e))
    if (real.length) throw new Error(`Page errors:\n${real.join('\n')}`)
  },
  app: async ({ blank, extensionId }, use) => { await signIn(blank, extensionId); await use(blank) },
})

export const expect = test.expect

/** Windows slide and grow into place: wait until they're there before taking hold of one. */
export const settled = (page: Page) => expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.win')].flatMap(w => w.getAnimations()).filter(a => a.playState === 'running').length)).toBe(0)
