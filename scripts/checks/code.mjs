import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

/*
 * The code rules of AGENTS.md that a script can see. Fails when
 *  - a file of code, styles or tests is over 300 lines
 *  - there are more `any`, or more lines over 200 characters, than scripts/checks/code-budget.json allows
 * The budget only goes down: `npm run check:code -- --lower` writes the numbers of now when they are smaller.
 */
const MOST = 300, WIDE = 200, BUDGET = 'scripts/checks/code-budget.json'
/** Not written here: a copy that is kept the same as its source (packages/code-map/UPSTREAM.md), and what tools make. The download page is a site of its own. */
const OTHERS = /^packages\/code-map\/|^site\/|^docs\/|\/public\/|\/gen\/|\.d\.ts$|\.min\./

/** `any` where a type stands: after `:`, `<`, `as`, `=>`, `|`, `&` or a comma, and as `any[]`. Not as a name, a key or a word in a text. */
const ANY = /(?<=(?::|<|\bas|=>|\||&|,|=)\s*)any\b(?=\s*(?:$|[;,)>|&={}]|\[\]))|\bany\[\]/g

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1e8 })
  .split('\n').filter(f => /\.(tsx?|m?js|css|rs)$/.test(f) && !OTHERS.test(f) && existsSync(f))

const now = { any: 0, 'long lines': 0 }, long = [], loose = []
for (const file of files) {
  const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
  if (lines.length > MOST) long.push(`${file}: ${lines.length} lines`)
  now['long lines'] += lines.filter(l => l.length > WIDE).length
  // Tests may say `any` of what they make up.
  if (/^(packages|apps)\/[^/]+\/(src|web|worker)\/.*\.tsx?$/.test(file)) for (const [i, l] of lines.entries()) {
    const found = l.replace(/\/\*.*?\*\/|(?:^|\s)\/\/.*|^\s*\*.*/g, '').match(ANY)?.length ?? 0
    if (found) loose.push(`${file}:${i + 1}`)
    now.any += found
  }
}

const budget = JSON.parse(readFileSync(BUDGET, 'utf8'))
if (process.argv.includes('--lower')) {
  for (const k of Object.keys(now)) budget[k] = Math.min(budget[k], now[k])
  writeFileSync(BUDGET, `${JSON.stringify(budget, null, 2)}\n`)
}
const grown = Object.keys(now).filter(k => now[k] > budget[k])
for (const k of Object.keys(now)) console.log(`${grown.includes(k) ? '✗' : '✓'} ${k.padEnd(11)} ${now[k]} of ${budget[k]}`)
console.log(`${long.length ? '✗' : '✓'} ${files.length} files, ${long.length} over ${MOST} lines`)
for (const l of long) console.error(`  ${l}`)
if (grown.includes('any')) for (const l of loose) console.error(`  any: ${l}`)
if (long.length || grown.length) { console.error('\nSplit a long file by what each part is for. Give a type instead of `any`, and break long lines. See “Code rules” in AGENTS.md.'); process.exit(1) }
