import { cp, mkdir, rm, copyFile, readFile, writeFile } from 'node:fs/promises'

await rm('dist-extension', { recursive: true, force: true })
await mkdir('dist-extension/images', { recursive: true })
await cp('dist', 'dist-extension', { recursive: true })
for (const size of [16, 32, 48, 128]) {
  await copyFile(`src/image/logo-${size}.png`, `dist-extension/images/logo-${size}.png`)
}
const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'))
manifest.version = JSON.parse(await readFile('package.json', 'utf8')).version
await writeFile('dist-extension/manifest.json', `${JSON.stringify(manifest, null, 2)}\n`)
console.log('Chrome extension package created at dist-extension/ (load it unpacked)')
