import { nodePath } from "../import.js";
import type { ParsedFile } from "../model/index.js";
import type { CrateInfo } from "../workspace/index.js";
import type { Resolution } from "./resolution.js";

interface Target {
  readonly crate: CrateInfo;
  readonly root: string;
  // `a::b` to the file that holds the module; `""` is the root file.
  readonly modules: Map<string, string>;
}

interface Found {
  readonly local: string;
  // The item in that file, or null when the path is the module itself.
  readonly item: string | null;
  // The path went on through something that isn't there.
  readonly lost: boolean;
}

const key = (path: readonly string[]) => path.join("::");
const MAX_HOPS = 8;

// Rust's module tree, built from `mod` lines the way the compiler does, and paths followed
// through it: `crate`, `self`, `super`, names in scope, other crates of the workspace, `pub use`.
export class RustResolver {
  private readonly targets: Target[] = [];
  private readonly places = new Map<string, { target: Target; path: readonly string[] }>();

  public constructor(
    private readonly files: ReadonlyMap<string, ParsedFile>,
    crates: readonly CrateInfo[],
  ) {
    for (const crate of crates) {
      for (const root of crate.targets) {
        if (!files.has(root)) continue;
        const target: Target = { crate, root, modules: new Map() };
        this.targets.push(target);
        this.grow(target, root, [], true);
      }
    }
  }

  public resolve(from: string, specifier: string): Resolution {
    const found = this.find(from, specifier);
    if (!found) return { kind: "external" };
    return found.lost ? { kind: "unresolved" } : { kind: "file", local: found.local, certain: true };
  }

  // Where a path leads, for a plugin that needs the function as well as the file.
  public find(from: string, specifier: string, hops = 0): Found | null {
    const place = this.places.get(from);
    const file = this.files.get(from);
    if (!place || !file?.rust || hops > MAX_HOPS) return null;
    const parts = specifier.split("::");
    const head = parts[0] as string;
    if (head === "crate") return this.follow(place.target, [], parts.slice(1), hops);
    if (head === "self" || head === "super") {
      const path = [...place.path];
      let at = head === "self" ? 1 : 0;
      for (; parts[at] === "super"; at += 1) path.pop();
      return this.follow(place.target, path, parts.slice(at), hops);
    }
    if (place.target.modules.has(key([...place.path, head])))
      return this.follow(place.target, place.path, parts, hops);
    const use = file.rust.uses.find((each) => !each.glob && each.alias === head);
    if (use && use.path !== specifier && use.path !== head)
      return this.find(from, key([use.path, ...parts.slice(1)]), hops + 1);
    const crate = this.targets.find((each) => each.crate.lib === each.root && each.crate.name === head);
    return crate ? this.follow(crate, [], parts.slice(1), hops) : null;
  }

  private follow(
    target: Target,
    base: readonly string[],
    rest: readonly string[],
    hops: number,
  ): Found | null {
    const path = [...base];
    let at = 0;
    while (at < rest.length && target.modules.has(key([...path, rest[at] as string])))
      path.push(rest[at++] as string);
    const local = target.modules.get(key(path));
    if (local === undefined) return null;
    const item = rest[at];
    if (item === undefined) return { local, item: null, lost: false };
    const rust = this.files.get(local)?.rust;
    const file = this.files.get(local);
    if (!file || !rust || file.exports.includes(item) || rust.inline.has(item))
      return { local, item, lost: false };
    // `pub use`: the module only passes it on.
    if (hops < MAX_HOPS) {
      const named = rust.uses.find((each) => !each.glob && each.alias === item);
      if (named) {
        const on = this.find(local, key([named.path, ...rest.slice(at + 1)]), hops + 1);
        if (on) return on;
      }
      for (const each of rust.uses.filter((use) => use.glob && use.public)) {
        const on = this.find(local, key([each.path, ...rest.slice(at)]), hops + 1);
        if (on && !on.lost && on.item && this.files.get(on.local)?.exports.includes(on.item)) return on;
      }
    }
    // A module that no file is there for, unless a macro makes it: names of items begin large.
    return { local, item, lost: rest.length - at > 1 && /^[a-z_]/.test(item) && !this.defines(file, item) };
  }

  private defines(file: ParsedFile, name: string): boolean {
    return new RegExp(`\\b(?:mod|fn|static|macro_rules!|use)\\s[^;{]*\\b${name}\\b`).test(file.text);
  }

  private grow(target: Target, local: string, path: readonly string[], root: boolean): void {
    if (target.modules.has(key(path))) return;
    target.modules.set(key(path), local);
    if (!this.places.has(local)) this.places.set(local, { target, path });
    const dir = nodePath.posix.dirname(local);
    const name = nodePath.posix.basename(local, ".rs");
    // `a.rs` keeps its modules in `a/`; a root file and `mod.rs` keep them beside them.
    const own = root || name === "mod" ? dir : nodePath.posix.join(dir, name);
    for (const each of this.files.get(local)?.rust?.modules ?? []) {
      const at = nodePath.posix.join(own, ...each.inside);
      const candidates = each.path
        ? [nodePath.posix.join(each.inside.length > 0 ? at : dir, each.path)]
        : [nodePath.posix.join(at, `${each.name}.rs`), nodePath.posix.join(at, each.name, "mod.rs")];
      const found = candidates.find((candidate) => this.files.has(candidate));
      if (found) this.grow(target, found, [...path, ...each.inside, each.name], false);
    }
  }
}
