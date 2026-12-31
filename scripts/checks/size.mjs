import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gzipSync } from 'node:zlib'

/*
 * What a page loads before it can show anything, and the background worker, against scripts/checks/size-budget.json (KB, gzipped).
 * Run after a build: `npm run check:size`, or with the folder of another build. The budget only goes down.
 */

const dir = process.argv[2] ?? 'build/app'
const budget = JSON.parse(readFileSync('scripts/checks/size-budget.json', 'utf8'))
const kb = files => Math.round([...files].reduce((n, f) => n + gzipSync(readFileSync(join(dir, f))).length, 0) / 1024)

/** The files a page names, with everything those import at once. */
function withImports(name, js = new Set()) {
  if (js.has(name)) return js
  js.add(name)
  const code = readFileSync(join(dir, name), 'utf8')
  for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["'](\.\/[^"']+\.js)["']/g)) withImports(`assets/${basename(m[1])}`, js)
  return js
}
function startup(page) {
  const html = readFileSync(join(dir, page), 'utf8')
  const js = new Set(), css = new Set(), add = name => withImports(name, js)
  for (const m of html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(js|css))"/g)) m[2] === 'js' ? add(m[1]) : css.add(m[1])
  return { js: kb(js), css: kb(css) }
}

const tab = startup('index.html'), popup = startup('popup-app.html')
const now = { 'tab js': tab.js, 'tab css': tab.css, 'popup js': popup.js, 'popup css': popup.css, 'background js': kb(withImports('background.js')) }
let over = false
for (const [name, size] of Object.entries(now)) {
  const most = budget[name]
  if (size > most) over = true
  console.log(`${size > most ? '✗' : '✓'} ${name.padEnd(14)} ${String(size).padStart(4)} KB of ${most}`)
}
if (over) { console.error('\nMore is loaded at the start than the budget allows. Load it when it is needed, or say why the budget should change.'); process.exit(1) }
