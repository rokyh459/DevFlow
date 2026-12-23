import { SPEC } from "../openapi/spec.js";
import { FileWalker, type WalkedFile } from "../walk/file-walker.js";
import { STARTS } from "../workspace/starts.js";

// What says how a project is put together.
const MANIFEST = /^(package\.json|composer\.json|Cargo\.toml|pnpm-workspace\.yaml|[tj]sconfig[\w.-]*\.json|\.gitignore)$/;

const DEFAULT_IGNORE: readonly string[] = Object.freeze([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".output",
  "vendor",
  "coverage",
  ".turbo",
  ".nuxt",
  ".svelte-kit",
  // Projects made up for tests: their routes are not this one's.
  "**/tests/**/fixture",
  "**/tests/**/fixtures",
  "**/test/**/fixtures",
  "**/__tests__/**/fixtures",
  "**/__fixtures__",
]);

// Every file a scan of a folder reads: what changes a map is a change in one of these. By itself,
// without a parser, so that asking whether a map is old costs little.
export class Inputs {
  private constructor() {}

  public static of(root: string, ignore: readonly string[] = []): Promise<WalkedFile[]> {
    return FileWalker.find(root, [...DEFAULT_IGNORE, ...ignore], Inputs.accepts);
  }

  public static accepts(this: void, name: string): boolean {
    return FileWalker.isSource(name) || MANIFEST.test(name) || STARTS.test(name) || SPEC.test(name);
  }
}
