import { cp, mkdir, rm, copyFile } from 'node:fs/promises'

await rm('dist-extension', { recursive: true, force: true })
await mkdir('dist-extension', { recursive: true })
await mkdir('dist-extension/images', { recursive: true })
await cp('dist', 'dist-extension', { recursive: true })
await copyFile('src/image/logo.png', 'dist-extension/images/logo.png')
await copyFile('extension/manifest.json', 'dist-extension/manifest.json')
await copyFile('extension/background.js', 'dist-extension/background.js')
await copyFile('extension/popup.html', 'dist-extension/popup.html')
await copyFile('extension/popup.js', 'dist-extension/popup.js')
console.log('Chrome extension package created at dist-extension/')
