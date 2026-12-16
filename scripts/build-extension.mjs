import { cp, mkdir, rm, copyFile, readFile, writeFile } from 'node:fs/promises'
import { RELEASE_KEY } from './extension-keys.mjs'

// The end-to-end tests build a second copy that talks to a fake GitHub on this computer.
const e2e = process.env.VITE_GITHUB_API
const from = e2e ? 'dist-e2e' : 'dist'
const out = e2e ? 'dist-e2e-extension' : 'dist-extension'

await rm(out, { recursive: true, force: true })
await mkdir(`${out}/images`, { recursive: true })
await cp(from, out, { recursive: true })
for (const size of [16, 32, 48, 128]) {
  await copyFile(`src/image/logo-${size}.png`, `${out}/images/logo-${size}.png`)
}
const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'))
manifest.version = JSON.parse(await readFile('package.json', 'utf8')).version
if (!e2e) manifest.key = RELEASE_KEY
if (e2e) manifest.host_permissions.push(`${new URL(e2e).origin.replace(/:\d+$/, '')}/*`)
await writeFile(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`Chrome extension package created at ${out}/ (load it unpacked)`)
