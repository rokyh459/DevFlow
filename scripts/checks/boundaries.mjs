import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, relative } from 'node:path'
import { APPS, PACKAGES } from '../lib/packages.mjs'

/*
 * Keeps the repo in the shape AGENTS.md describes. Fails when
 *  - a package imports one that isn't in its list (scripts/lib/packages.mjs), or reaches into one with ../
 *  - a module (packages/modules/src/<id>) reaches into another past its index, or a page into another page
 *  - a backend is named anywhere but on the line that picks it
 *  - a package or app uses something its package.json doesn't name
 *  - tsconfig.json or the workspaces don't list the same packages
 *  - something new lies in the root, or loose in a package that has only folders
 */
const ROOT = new Set(['.agents', '.claude', '.github', '.gitignore', 'AGENTS.md', 'CLAUDE.md', 'README.md', 'USER_GUIDE.md', 'apps', 'contracts', 'docs', 'downloads', 'package-lock.json', 'package.json', 'packages', 'playwright.config.ts', 'scripts', 'site', 'tests', 'tsconfig.json', 'vitest.config.ts'])
const FOLDERS_ONLY = ['kit', 'modules']
const names = Object.keys(PACKAGES), wrong = []
const say = (rule, what) => wrong.push(`${rule}\n    ${what}`)
const json = file => JSON.parse(readFileSync(file, 'utf8'))

const all = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(f => f && existsSync(f))
for (const top of new Set(all.map(f => f.split('/')[0]))) if (!ROOT.has(top)) say('The root holds only what is named in scripts/checks/boundaries.mjs', top)

const known = new Set(all)
const found = path => [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find(p => known.has(p))
const areaOf = file => { const m = /^(packages|apps)\/([^/]+)\//.exec(file); return m ? { kind: m[1], name: m[2] } : null }
const mine = file => { const a = areaOf(file); return a && (a.kind === 'packages' ? names.includes(a.name) && file.startsWith(`packages/${a.name}/src/`) : APPS.includes(a.name) && !/\/(src-tauri|e2e|test)\/|vite\.config/.test(file)) }
const backendOf = file => /^packages\/(?:backend|app)\/src\/(?:backend\/)?(github|api)\//.exec(file)?.[1]
const picks = new Set(['packages/backend/src/index.ts', 'packages/app/src/backend/index.ts'])
const IMPORT = /(?:^(?:import|export|\})[^'"\n=]*?\bfrom\s+|^import\s+|\bimport\(\s*)['"]([^'"\n]+)['"]/gm
const used = {}

for (const file of all) {
  if (!/\.tsx?$/.test(file) || !mine(file)) continue
  const { kind, name } = areaOf(file)
  if (FOLDERS_ONLY.includes(name) && kind === 'packages' && file.split('/').length === 4) say(`packages/${name}/src has only folders`, file)
  for (const [, spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    const own = /^@devflow\/([^/]+)(.*)$/.exec(spec)
    if (!own && !spec.startsWith('.')) {
      const dep = /^(@[\w.-]+\/[\w.-]+|[\w.-]+)(?=\/|$)/.exec(spec)?.[1]
      if (dep) (used[`${kind}/${name}`] ??= new Map()).set(dep, file)
      continue
    }
    if (own) (used[`${kind}/${name}`] ??= new Map()).set(`@devflow/${own[1]}`, file)
    const path = (own ? join('packages', own[1], 'src', own[2]) : join(dirname(file), spec)).replace(/\?.*$/, '')
    const to = found(path), b = to && areaOf(to)
    if (own && !to) { say('It imports what isn’t there', `${file}: ${spec}`); continue }
    if (!b) continue
    const line = `${file} imports ${to}`
    if (b.kind === 'packages' && names.includes(b.name) && !(b.kind === kind && b.name === name)) {
      if (!own) say('Another package is imported as @devflow/<name>, not with ../', line)
      if (kind === 'packages' && !PACKAGES[name].includes(b.name)) say(`${name} may not know ${b.name}`, line)
    }
    if (b.kind === 'apps' && kind === 'packages') say('A package may not know an app', line)
    if (own && own[1] === name && kind === 'packages') say('Inside a package, imports are relative', line)
    const from = file.split('/'), at = to.split('/')
    if (name === 'modules' && b.name === 'modules' && from[3] !== at[3] && from[3] !== 'system' && at[3] !== 'system' && !/^index\.tsx?$/.test(at.slice(4).join('/'))) say('A module is reached through its index', line)
    if (to.startsWith('packages/app/src/pages/') && file.startsWith('packages/app/src/pages/') && from[4] !== at[4]) say('A page doesn’t know another page', line)
    const its = backendOf(to)
    if (its && backendOf(file) !== its && !picks.has(file)) say('Only the line that picks a backend may name one', line)
  }
}

const root = json('package.json')
const inRoot = { ...root.dependencies, ...root.devDependencies }
for (const [area, deps] of Object.entries(used)) {
  const file = `${area}/package.json`
  if (!existsSync(file)) { say('Every package and app has a package.json', file); continue }
  const pkg = json(file), named = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }
  for (const [dep, where] of deps) if (!(dep in named) && !(`@types/${dep}` in inRoot && !(dep in inRoot))) say(`${file} doesn’t name ${dep}`, where)
}
const spaces = new Set(root.workspaces), paths = json('tsconfig.json').compilerOptions.paths ?? {}
for (const n of names) {
  if (!spaces.has(`packages/${n}`)) say('package.json’s workspaces miss a package', n)
  if (!paths[`@devflow/${n}/*`]) say('tsconfig.json’s paths miss a package', n)
}
for (const a of APPS) if (!spaces.has(`apps/${a}`)) say('package.json’s workspaces miss an app', a)

if (wrong.length) {
  console.error(`${wrong.length} thing${wrong.length > 1 ? 's' : ''} out of place:\n\n  ${wrong.join('\n  ')}\n\nWhere things go: AGENTS.md. From ${relative('.', 'scripts/checks/boundaries.mjs')}.`)
  process.exit(1)
}
console.log(`Everything is in its place: ${names.length} packages, ${APPS.length} apps.`)
