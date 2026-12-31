import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const from = 'packages/code-map', to = 'packages/devflow-chrome-mcp/map'

/**
 * What reads a project's code (packages/code-map), as the helper has it: a file that needs no package (`scan`), a
 * small one that only says whether files changed (`stamp`), and the grammars for PHP and Rust beside it. Made anew by every build, never kept in git.
 */
export async function buildCodeMap() {
  if (!(await stat(`${from}/node_modules/typescript`).catch(() => null))) throw new Error(`Run npm ci --prefix ${from} first: the helper carries the code map.`)
  await rm(to, { recursive: true, force: true })
  await mkdir(to, { recursive: true })
  await build({
    entryPoints: { scan: `${from}/src/scan.ts`, stamp: `${from}/src/stamp.ts` }, outdir: to, outExtension: { '.js': '.mjs' }, bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node18', legalComments: 'none', logLevel: 'error',
    // TypeScript's own file is CommonJS and asks for these.
    banner: { js: "import{createRequire as __cr}from'node:module';import{fileURLToPath as __fu}from'node:url';import{dirname as __dn}from'node:path';const require=__cr(import.meta.url),__filename=__fu(import.meta.url),__dirname=__dn(__filename);" },
  })
  await Promise.all([
    copyFile(`${from}/node_modules/web-tree-sitter/tree-sitter.wasm`, `${to}/tree-sitter.wasm`),
    copyFile(`${from}/node_modules/tree-sitter-php/tree-sitter-php.wasm`, `${to}/tree-sitter-php.wasm`),
    copyFile(`${from}/node_modules/tree-sitter-rust/tree-sitter-rust.wasm`, `${to}/tree-sitter-rust.wasm`),
    copyFile(`${from}/NOTICE`, `${to}/NOTICE`),
  ])
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await buildCodeMap()
