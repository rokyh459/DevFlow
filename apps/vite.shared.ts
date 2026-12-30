import react from '@vitejs/plugin-react'
import { resolve, join, relative } from 'node:path'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import type { Plugin } from 'vite'
import { withStyles } from '../scripts/lib/dev-styles.mjs'
import { alias, repo } from '../scripts/lib/packages.mjs'

/** What the builds of every app share: the extension's, the desktop's, the phone's and the website's. */
export { alias, repo }

/** The PDF viewer's data (built-in fonts, character maps, image decoders), served from pdfjs/ next to the app. */
function pdfjsData(): Plugin {
  const from = resolve(repo, 'node_modules/pdfjs-dist')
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
  return { name: 'styles-first', apply: 'serve', transformIndexHtml: { order: 'pre', handler: html => withStyles(html, `/@fs${repo}`) } }
}

/** The parts of packages/ui/src come through one index file, and importing one does nothing by itself: a page then loads only those it uses. */
function uiParts(): Plugin {
  return { name: 'ui-parts', apply: 'build', transform: (_, id) => (/\/packages\/ui\/src\/[^?]*\.tsx?$/.test(id) ? { moduleSideEffects: false } : null) }
}

/**
 * A backend (packages/backend/src, and its screens in packages/app/src/backend) is one import with parts for pages and for the background.
 * Importing its code does nothing by itself, which Vite can't know: said here, so each gets only the part it uses.
 */
function backendParts(): Plugin {
  return { name: 'backend-parts', apply: 'build', transform: (_, id) => (/\/packages\/(backend\/src|app\/src\/backend)\/[^?]*\.ts$/.test(id) ? { moduleSideEffects: false } : null) }
}

/**
 * packages/backend/src/index.ts and packages/app/src/backend/index.ts say which backend every build has. For the tests of the other one, a
 * build can be asked for it without changing those lines: DEVFLOW_BACKEND=api.
 */
function otherBackend(): Plugin {
  const other = process.env.DEVFLOW_BACKEND
  if (other && !/^[a-z]+$/.test(other)) throw new Error('DEVFLOW_BACKEND is the name of a folder in packages/backend/src.')
  const lines: Record<string, string> = { [resolve(repo, 'packages/backend/src/index.ts')]: `export * from './${other}'`, [resolve(repo, 'packages/app/src/backend/index.ts')]: `export * from './${other}/screens'` }
  return { name: 'other-backend', enforce: 'pre', load: id => (other && lines[id.split('?')[0]]) || null }
}

export const shared = {
  resolve: { alias },
  plugins: [otherBackend(), react(), pdfjsData(), snapshotLast(), stylesFirst(), backendParts(), uiParts()],
  publicDir: resolve(repo, 'packages/app/public'),
  envDir: repo,
  // The diagram's painter loads its layout engine only when it is needed, which a classic worker can't.
  worker: { format: 'es' as const, plugins: () => [otherBackend(), backendParts()] },
}
