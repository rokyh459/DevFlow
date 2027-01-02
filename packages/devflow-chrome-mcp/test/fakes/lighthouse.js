import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * A Lighthouse that is made up: a real result that was kept (lhr.json), given at once. The path of the address says what
 * happens: /slow takes long, /down doesn't open, /private leads to /login, /fast is a better page, and /better is one from the second time on. `npm` in `bin` puts it in place, as the real one would.
 */
const LHR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lhr.json')
const FILES = {
  'lighthouse/core/index.js': `import { existsSync, readFileSync, writeFileSync } from 'node:fs'
    const once = new URL('./once', import.meta.url)
    export default async (url, flags, config) => {
      const at = new URL(url), lhr = JSON.parse(readFileSync(${JSON.stringify(LHR)}, 'utf8'))
      if (at.pathname === '/slow') await new Promise(ok => setTimeout(ok, 60_000))
      await new Promise(ok => setTimeout(ok, 400))
      if (at.pathname === '/down') return { lhr: { ...lhr, runtimeError: { code: 'CHROME_INTERSTITIAL_ERROR', message: 'no' } } }
      const again = at.pathname === '/better' && existsSync(once)
      if (at.pathname === '/better') writeFileSync(once, '')
      if (at.pathname === '/fast' || again) { lhr.categories.performance.score = 0.99; lhr.categories.seo.score = 1; lhr.audits['meta-description'].score = 1 }
      if (config) lhr.categories.performance.score = 0.97
      const final = at.pathname === '/private' ? new URL('/login', at).href : url
      return { lhr: { ...lhr, requestedUrl: url, finalDisplayedUrl: final, fetchTime: new Date().toISOString() } }
    }`,
  'lighthouse/core/config/desktop-config.js': 'export default { desktop: true }',
  'lighthouse/core/lib/median-run.js': 'export const computeMedianRun = runs => runs[1]',
  'lighthouse/report/generator/report-generator.js': 'export const ReportGenerator = { generateReport: lhr => `<!doctype html><title>Report</title>${lhr.requestedUrl}` }',
  'chrome-launcher/dist/index.js': `import { writeFileSync } from 'node:fs'
    export const launch = async ({ userDataDir }) => { writeFileSync(userDataDir + '/here', ''); return { port: 1, kill: async () => {} } }`,
}
export function fakePackages(into) {
  for (const [name, text] of Object.entries(FILES)) {
    const file = path.join(into, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  for (const name of ['lighthouse', 'chrome-launcher']) writeFileSync(path.join(into, name, 'package.json'), '{"type":"module"}')
}
/** An `npm` for the front of the PATH. `fails`: what it says instead. */
export function fakeNpm(bin, { fails = '' } = {}) {
  mkdirSync(bin, { recursive: true })
  const run = fails ? `process.stderr.write(${JSON.stringify(fails)}); process.exit(1)`
    : `import(${JSON.stringify(import.meta.url)}).then(m => setTimeout(() => m.fakePackages(process.cwd() + '/node_modules'), 600))`
  writeFileSync(path.join(bin, 'npm'), `#!${process.execPath}\n${run}\n`)
  chmodSync(path.join(bin, 'npm'), 0o755)
}
export const lhr = () => JSON.parse(readFileSync(LHR, 'utf8'))
