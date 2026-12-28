import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve, join, relative } from 'node:path'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import type { Plugin } from 'vite'
import { withStyles } from './scripts/dev-styles.mjs'

/** The PDF viewer's data (built-in fonts, character maps, image decoders), served from pdfjs/ next to the app. */
function pdfjsData(): Plugin {
  const from = resolve(__dirname, 'node_modules/pdfjs-dist')
  const dirs = ['standard_fonts', 'cmaps', 'wasm']
  const files = (dir: string): string[] => readdirSync(dir).flatMap(n => statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)])
  return {
    name: 'pdfjs-data',
    generateBundle() {
      for (const d of dirs) for (const f of files(join(from, d))) this.emitFile({ type: 'asset', fileName: `pdfjs/${relative(from, f)}`, source: readFileSync(f) })
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const f = join(from, decodeURIComponent((req.url ?? '').split('?')[0]))
        if (!f.startsWith(from) || !dirs.some(d => f.startsWith(join(from, d))) || !statSync(f, { throwIfNoEntry: false })?.isFile()) return next()
        res.end(readFileSync(f))
      })
    },
  }
}

/** The script that paints the picture of the page comes after the app's stylesheet: a page's own, which it adds, override that one. */
function snapshotLast(): Plugin {
  const tag = /[ \t]*<script src="[^"]*snapshot\.js"><\/script>\n?/
  return { name: 'snapshot-last', apply: 'build', transformIndexHtml: { order: 'post', handler: html => { const found = tag.exec(html)?.[0]; return found ? html.replace(found, '').replace('</head>', () => `${found.trimEnd()}\n  </head>`) : html } } }
}

/** npm run dev:web: the styles before the first paint there too. */
function stylesFirst(): Plugin {
  return { name: 'styles-first', apply: 'serve', transformIndexHtml: { order: 'pre', handler: (html, { server }) => withStyles(html, server?.config.root === __dirname ? '' : `/@fs${__dirname}`) } }
}

/** The parts of src/ui come through one index file, and importing one does nothing by itself: a page then loads only those it uses. */
function uiParts(): Plugin {
  return { name: 'ui-parts', apply: 'build', transform: (_, id) => (/\/src\/ui\/[^?]*\.tsx?$/.test(id) ? { moduleSideEffects: false } : null) }
}

export default defineConfig({
  plugins: [react(), pdfjsData(), snapshotLast(), stylesFirst(), uiParts()],
  base: './',
  // The diagram's painter loads its layout engine only when it is needed, which a classic worker can't.
  worker: { format: 'es' },
  build: {
    outDir: process.env.VITE_GITHUB_API ? 'dist-e2e' : 'dist',
    // The background service worker has no document: no preload polyfill, no dynamic-import helper.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        popup: resolve(__dirname, 'popup.html'),
        'popup-app': resolve(__dirname, 'popup-app.html'),
        offscreen: resolve(__dirname, 'offscreen.html'),
        background: resolve(__dirname, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: chunk => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
})
