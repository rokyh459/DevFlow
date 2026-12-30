import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { repo, shared } from '../vite.shared'

/** The accessibility checker, unchanged and with its licence. Inspect puts it in a page that is checked, so no page of DevFlow loads it. */
function axeCore(): Plugin {
  const from = (name: string) => readFileSync(resolve(repo, 'node_modules/axe-core', name))
  return {
    name: 'axe-core', apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'axe.min.js', source: from('axe.min.js') })
      this.emitFile({ type: 'asset', fileName: 'licenses/axe-core.txt', source: from('LICENSE') })
      this.emitFile({ type: 'asset', fileName: 'licenses/axe-core-3rd-party.txt', source: from('LICENSE-3RD-PARTY.txt') })
    },
  }
}

export default defineConfig({
  ...shared,
  plugins: [...shared.plugins, axeCore()],
  root: __dirname,
  base: './',
  server: { fs: { allow: [repo] } },
  build: {
    outDir: resolve(repo, process.env.VITE_GITHUB_API ? 'build/app-e2e' : 'build/app'),
    emptyOutDir: true,
    // The background service worker has no document: no preload polyfill, no dynamic-import helper.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        popup: resolve(__dirname, 'popup.html'),
        'popup-app': resolve(__dirname, 'popup-app.html'),
        offscreen: resolve(__dirname, 'offscreen.html'),
        background: resolve(repo, 'packages/worker/src/index.ts'),
      },
      output: {
        entryFileNames: chunk => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
})
