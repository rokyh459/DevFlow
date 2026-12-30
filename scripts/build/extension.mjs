import { cp, mkdir, rm, copyFile, readFile, writeFile } from 'node:fs/promises'
import { packHelper } from './helper.mjs'
import { RELEASE_KEY } from '../lib/extension-keys.mjs'

// The end-to-end tests build a second copy that talks to a fake GitHub on this computer.
const e2e = process.env.VITE_GITHUB_API
const from = e2e ? 'build/app-e2e' : 'build/app'
const out = e2e ? 'build/extension-e2e' : 'build/extension'

await rm(out, { recursive: true, force: true })
await mkdir(`${out}/images`, { recursive: true })
await cp(from, out, { recursive: true })
for (const size of [16, 32, 48, 128]) {
  await copyFile(`packages/ui/src/logo/logo-${size}.png`, `${out}/images/logo-${size}.png`)
}
const manifest = JSON.parse(await readFile('apps/extension/manifest.json', 'utf8'))
manifest.version = e2e ? JSON.parse(await readFile('package.json', 'utf8')).version : await bumpVersion(process.argv[2] ?? process.env.BUMP ?? 'patch')
if (!e2e) manifest.key = RELEASE_KEY
if (e2e) manifest.host_permissions.push(`${new URL(e2e).origin.replace(/:\d+$/, '')}/*`)
await writeFile(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`)
if (!e2e) await packHelper(`${out}/helper`)
console.log(`Chrome extension package created at ${out}/ (load it unpacked)`)

/**
 * Every release build gets a new version, by the kind of change: `npm run build:extension -- patch` (the default:
 * fixes), `minor` (new features) or `major` (breaking changes). Kept in package.json, its lock and the manifest.
 * `none` keeps the version: a release is built again from its tag (.github/workflows/extension.yml).
 */
async function bumpVersion(kind) {
  if (kind === 'none') return JSON.parse(await readFile('package.json', 'utf8')).version
  const at = ['major', 'minor', 'patch'].indexOf(kind)
  if (at < 0) throw new Error(`Unknown change type "${kind}": use major, minor, patch or none.`)
  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const parts = pkg.version.split('.').map(Number)
  parts[at]++
  for (let i = at + 1; i < 3; i++) parts[i] = 0
  const version = parts.join('.')
  const write = async (file, set) => {
    const json = JSON.parse(await readFile(file, 'utf8'))
    set(json)
    await writeFile(file, `${JSON.stringify(json, null, 2)}\n`)
  }
  await write('package.json', j => { j.version = version })
  await write('package-lock.json', j => { j.version = version; if (j.packages?.['']) j.packages[''].version = version })
  await write('apps/extension/manifest.json', j => { j.version = version })
  console.log(`Version ${pkg.version} → ${version} (${kind})`)
  return version
}
