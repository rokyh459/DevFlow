import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import base from '../vite.config'

/** The Android app's pages: the extension's app, with mobile/web/chrome.ts in front of it. */
const root = resolve(__dirname, 'web')
const version = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')).version

export default defineConfig({
  plugins: base.plugins,
  root,
  publicDir: resolve(__dirname, '../public'),
  base: '/',
  worker: base.worker,
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  build: {
    outDir: resolve(__dirname, '../dist-mobile'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: { index: resolve(root, 'index.html'), background: resolve(root, 'background.html') },
      output: { entryFileNames: 'assets/[name]-[hash].js' },
    },
  },
})
