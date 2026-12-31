import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { appPolicy } from '../policy'
import { repo, shared } from '../vite.shared'

/**
 * The desktop app's pages: the extension's app, with apps/desktop/web/chrome.ts in front of it. Same plugins and public
 * folder as the extension's build, so the two look the same down to the fonts.
 */
const root = resolve(__dirname, 'web')
const version = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf8')).version

export default defineConfig({
  ...shared,
  plugins: [...shared.plugins, appPolicy()],
  root,
  base: '/',
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 1430, strictPort: true, fs: { allow: [repo] } },
  clearScreen: false,
  build: {
    outDir: resolve(repo, 'build/desktop'),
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
