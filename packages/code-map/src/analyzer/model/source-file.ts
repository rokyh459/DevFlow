import type { FileRole, GraphLanguage, SyntaxNode, Tree, ts } from "../import.js";

// One import as written. `names` are what it takes: `default`, a named export, or `*` for a
// namespace, a re-export of everything, or a side-effect import.
export interface ImportRef {
  readonly specifier: string;
  readonly names: readonly string[];
  readonly line: number;
  // PHP's implicit references (`extends Base` in the same namespace) are not imports a
  // reader wrote, so they make edges but never count against coverage.
  readonly implicit?: boolean;
  // Nothing of it is there when the file loads: `import type`, `import()`, a path in a string.
  readonly lazy?: boolean;
  // `import.meta.glob("./pages/*.tsx")`: every file the pattern names.
  readonly glob?: boolean;
  // Rust's `mod x;`: the file is part of the crate, which doesn't say that it is used.
  readonly declares?: boolean;
}

export interface SourceFile {
  // Unique in the document: relative to the repository, prefixed with it when there are many.
  readonly path: string;
  // Relative to the repository root, `/`-separated: what plugins match on.
  readonly local: string;
  readonly absolute: string;
  readonly repository: string;
  // The folder of the package or composer project that owns the file, `""` at the root.
  readonly packageDir: string;
  readonly language: GraphLanguage;
  readonly text: string;
  readonly loc: number;
}

export interface ParsedFile extends SourceFile {
  readonly imports: readonly ImportRef[];
  readonly exports: readonly string[];
  // One of the two, by language; plugins read whichever their framework is written in.
  readonly typescript?: ts.SourceFile;
  readonly php?: {
    readonly tree: Tree;
    readonly root: SyntaxNode;
    readonly namespace: string | null;
    readonly uses: ReadonlyMap<string, string>;
  };
  readonly rust?: RustFile;
  role: FileRole;
}

// One name a `use` brings into a Rust file: `use crate::a::b as c` is `c` for `crate::a::b`.
export interface RustUse {
  readonly alias: string;
  readonly path: string;
  readonly public: boolean;
  readonly glob: boolean;
}

export interface RustFile {
  readonly tree: Tree;
  readonly root: SyntaxNode;
  readonly uses: readonly RustUse[];
  // `mod x;`, with the folders of the inline modules around it and its `#[path]`.
  readonly modules: readonly { name: string; inside: readonly string[]; path: string | null }[];
  // Modules written out in the file itself.
  readonly inline: ReadonlySet<string>;
}
