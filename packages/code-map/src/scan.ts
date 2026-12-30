import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Analyzer } from './analyzer/index.js'
import type { GraphDocument } from './graph/index.js'
import { SCAN } from './stamp.js'

/** What DevFlow's helper has of this package: bundled into one file, with the grammars beside it (scripts/build/code-map.mjs). */
const beside = (name: string) => path.join(path.dirname(fileURLToPath(import.meta.url)), name)

export const scan = (root: string, options: { name: string; commit?: string | null; branch?: string | null; progress?: (read: number, total: number) => void }): Promise<GraphDocument> =>
  Analyzer.run({ repositories: [{ name: options.name, root, commit: options.commit ?? null, branch: options.branch ?? null }], progress: options.progress, version: `${SCAN}`, phpGrammar: beside('tree-sitter-php.wasm'), rustGrammar: beside('tree-sitter-rust.wasm') })
