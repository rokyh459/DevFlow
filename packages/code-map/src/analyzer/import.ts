// Everything this package takes from outside itself, in one place. Node-only: nothing here
// may reach a browser bundle, which is why a scan is a process of its own.

// ── node ─────────────────────────────────────────────────────────────────────
export { readdir, readFile, stat } from "node:fs/promises";
export { createRequire } from "node:module";
export { default as nodePath } from "node:path";
// ── the graph ───────────────────────────────────────────────────
export {
  type FileRole,
  GRAPH_VERSION,
  type GraphCall,
  type GraphDocument,
  type GraphEdge,
  type GraphFile,
  type GraphFramework,
  type GraphLanguage,
  type GraphRoute,
  HTTP_METHODS,
  type HttpMethod,
} from "../graph/index.js";
// ── its algorithms ───────────────────────────────────────────────────────
export { GraphIndex } from "../graph/index.js";
// ── typescript ───────────────────────────────────────────────────────────────
export { default as ts } from "typescript";
// ── web-tree-sitter ──────────────────────────────────────────────────────────
export { Language, type Node as SyntaxNode, Parser, type Tree } from "web-tree-sitter";
// ── yaml ─────────────────────────────────────────────────────────────────────
export { parse as parseYaml } from "yaml";
// ── smol-toml ────────────────────────────────────────────────────────────────
export { parse as parseToml } from "smol-toml";
