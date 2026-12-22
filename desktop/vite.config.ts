import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import base from '../vite.config'

/**
 * The desktop app's pages: the extension's app, with desktop/web/chrome.ts in front of it. Same plugins and public
 * folder as the extension's build, so the two look the same down to the fonts.
 */
const root = resolve(__dirname, 'web')
const version = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')).version

export default defineConfig({
  plugins: base.plugins,
  root,
  publicDir: resolve(__dirname, '../public'),
  base: '/',
  worker: base.worker,
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 1430, strictPort: true, fs: { allow: [resolve(__dirname, '..')] } },
  clearScreen: false,
  build: {
    outDir: resolve(__dirname, '../dist-desktop'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        quick: resolve(root, 'quick.html'),
        background: resolve(root, 'background.html'),
      },
      output: { entryFileNames: 'assets/[name]-[hash].js' },
    },
  },
})
