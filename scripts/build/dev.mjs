/**
 * npm run dev: DevFlow with hot reload, as its own extension in build/extension-dev/.
 *
 * - The pages load from a Vite dev server on this computer, so an edit shows up in place (Chrome allows that for
 *   unpacked extensions only).
 * - The service worker has to be a file. It is rebuilt on every change; when it really differs, the worker sees that
 *   and reloads the extension, then opens its tabs again.
 */
import { createHash } from 'node:crypto'
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { watch } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { build, createServer } from 'vite'
import { withStyles } from '../lib/dev-styles.mjs'
import { alias } from '../lib/packages.mjs'
import { DEV_ID, DEV_KEY } from '../lib/extension-keys.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const out = resolve(root, 'build/extension-dev')
const port = Number(process.env.DEV_PORT) || 5199
const origin = `http://127.0.0.1:${port}`
const at = (...p) => resolve(root, ...p)

/* ── Files Chrome reads from disk ── */

async function writeStatic() {
  await mkdir(`${out}/images`, { recursive: true })
  await cp(at('packages/app/public'), out, { recursive: true })
  for (const size of [16, 32, 48, 128]) await copyFile(at(`packages/ui/src/logo/logo-${size}.png`), `${out}/images/logo-${size}.png`)

  await copyFile(at('node_modules/axe-core/axe.min.js'), `${out}/axe.min.js`)

  // Vite normally puts this in the page as an inline script, which extensions don't allow.
  const preamble = `import { injectIntoGlobalHook } from '${origin}/@react-refresh'\ninjectIntoGlobalHook(window)\nwindow.$RefreshReg$ = () => {}\nwindow.$RefreshSig$ = () => type => type\n`
  await writeFile(`${out}/dev-preamble.js`, preamble)
  const pages = []
  for (const page of ['index.html', 'popup.html', 'popup-app.html']) {
    const html = withStyles(await readFile(at('apps/extension', page), 'utf8'), `${origin}/@fs${at('.')}`).replace(/<script type="module" src="\.(\/[^"]+)"><\/script>/,
      `<script type="module" src="${origin}/@vite/client"></script>\n    <script type="module" src="/dev-preamble.js"></script>\n    <script type="module" src="${origin}$1"></script>`)
    await writeFile(`${out}/${page}`, html)
    pages.push(html)
  }

  const manifest = JSON.parse(await readFile(at('apps/extension/manifest.json'), 'utf8'))
  manifest.name = 'DevFlow (dev)'
  manifest.key = DEV_KEY
  manifest.version = JSON.parse(await readFile(at('package.json'), 'utf8')).version
  manifest.host_permissions.push('http://127.0.0.1/*')
  manifest.content_security_policy.extension_pages = manifest.content_security_policy.extension_pages
    .replace("script-src 'self'", `script-src 'self' ${origin}`).replace("img-src 'self'", `img-src 'self' ${origin}`)
  const text = JSON.stringify(manifest, null, 2)
  await writeFile(`${out}/manifest.json`, text)
  return [text, ...pages, ...await Promise.all(['snapshot.js', 'theme-init.js'].map(f => readFile(at('packages/app/public', f), 'utf8')))].join('\0')
}

/* ── The service worker ── */

/** Runs inside the dev worker, added to the end of it. Asks the dev server which build is current. */
async function stayCurrent(url, mine) {
  const KEY = 'devflow_dev_tabs'
  const { [KEY]: tabs } = await chrome.storage.local.get(KEY)
  await chrome.storage.local.remove(KEY)
  for (const t of tabs ?? []) await chrome.tabs.create(t).catch(() => {})
  for (;;) {
    try {
      const current = await (await fetch(`${url}?have=${mine}`)).text()
      if (current && current !== mine) {
        // A reload closes the extension's tabs: remember them.
        const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'] })
        const open = await Promise.all(pages.map(async p => {
          const t = await chrome.tabs.get(p.tabId)
          return { url: p.documentUrl, windowId: t.windowId, index: t.index, active: t.active, pinned: t.pinned }
        }))
        await chrome.storage.local.set({ [KEY]: open })
        return chrome.runtime.reload()
      }
    } catch {
      await new Promise(ok => setTimeout(ok, 2000)) // the dev server isn't running
    }
    await chrome.runtime.getPlatformInfo() // an extension call, so Chrome keeps the worker awake
  }
}

let worker = null, files = '', current = '', waiting = []
async function publish(why) {
  if (!worker) return
  const id = createHash('sha256').update(files).update(worker.code).digest('hex').slice(0, 12)
  if (id === current) return
  const map = worker.map ? `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(worker.map.toString()).toString('base64')}` : ''
  await writeFile(`${out}/background.js`, `${worker.code}\n;(${stayCurrent})(${JSON.stringify(`${origin}/__devflow/build`)}, ${JSON.stringify(id)})${map}\n`)
  if (current) console.log(`  ${why} changed: reloading the extension`)
  current = id
  for (const answer of waiting.splice(0)) answer()
}

/** Answers at once when the worker is out of date, otherwise when there's a new build (or after 20 s). */
const buildRoute = {
  name: 'devflow-build-route',
  configureServer(server) {
    server.middlewares.use('/__devflow/build', (req, res) => {
      let done = false
      const answer = () => { if (!done) { done = true; clearTimeout(timer); res.setHeader('Content-Type', 'text/plain'); res.end(current) } }
      const timer = setTimeout(answer, 20_000)
      if (current && new URL(req.url, origin).searchParams.get('have') !== current) answer()
      else waiting.push(answer)
      res.on('close', () => { done = true; clearTimeout(timer); waiting = waiting.filter(w => w !== answer) })
    })
  },
}

/* ── Go ── */

files = await writeStatic()
const server = await createServer({
  configFile: at('apps/extension/vite.config.ts'), clearScreen: false, plugins: [buildRoute],
  server: { host: '127.0.0.1', port, strictPort: true, origin, cors: { origin: /^chrome-extension:\/\// }, watch: { ignored: [`${at('build')}/**`] } },
})
await server.listen()

/** Takes the built worker instead of writing it: publish() adds its own part and decides whether it is new. */
const takeWorker = {
  name: 'devflow-take-worker',
  async generateBundle(_options, bundle) {
    const chunk = Object.values(bundle).find(c => c.type === 'chunk' && c.isEntry)
    worker = { code: chunk.code, map: chunk.map }
    await publish('Background code')
  },
}
const watcher = await build({
  root, configFile: false, base: './', mode: 'development', logLevel: 'silent', publicDir: false, plugins: [takeWorker], resolve: { alias },
  worker: { format: 'es' },
  build: {
    outDir: at('build/dev-worker'), watch: {}, write: false, minify: false, sourcemap: true, modulePreload: { polyfill: false },
    rollupOptions: { input: at('packages/worker/src/index.ts'), output: { format: 'es', inlineDynamicImports: true } },
  },
})
watcher.on('event', e => {
  if (e.code === 'ERROR') console.error(`  The background worker doesn't build; the last good one stays.\n  ${e.error.message}`)
  if (e.code === 'BUNDLE_END') e.result.close()
})
await new Promise(ok => watcher.on('event', e => { if (e.code === 'END') ok() }))

let later = null
const staticChanged = () => {
  clearTimeout(later)
  later = setTimeout(async () => {
    try { files = await writeStatic(); await publish('Manifest, HTML or public files') } catch (e) { console.error(`  ${e.message}`) }
  }, 150)
}
watch(at('packages/app/public'), staticChanged)
// The pages and the manifest. The folder, not the files: many editors save by replacing the file, which ends a watch on it.
watch(at('apps/extension'), staticChanged)

console.log(`
  DevFlow (dev) is ready, with hot reload.

  The first time: chrome://extensions, Developer mode, Load unpacked, and choose
  ${out}
  It shows up as "DevFlow (dev)", next to the normal DevFlow.

  Field candidates: chrome-extension://${DEV_ID}/index.html#/sandbox/forms

  Keep this running while you work. Ctrl+C stops it.
`)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await Promise.all([watcher.close(), server.close()]); process.exit(0) })
