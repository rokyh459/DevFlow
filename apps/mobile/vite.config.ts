import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { appPolicy } from '../policy'
import { repo, shared } from '../vite.shared'

/** The Android app's pages: the extension's app, with apps/mobile/web/chrome.ts in front of it. */
const root = resolve(__dirname, 'web')
const version = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf8')).version

export default defineConfig({
  ...shared,
  plugins: [...shared.plugins, appPolicy()],
  root,
  base: '/',
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  build: {
    outDir: resolve(repo, 'build/mobile'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: { index: resolve(root, 'index.html'), background: resolve(root, 'background.html') },
      output: { entryFileNames: 'assets/[name]-[hash].js' },
    },
  },
})
