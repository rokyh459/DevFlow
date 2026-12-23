import { nodePath, parseToml } from "../import.js";

// One `Cargo.toml` with a package: the name its library has in code, the files its targets
// start from, and what it depends on.
export interface CrateInfo {
  readonly dir: string;
  readonly name: string;
  readonly lib: string | null;
  readonly targets: readonly string[];
  readonly dependencies: ReadonlySet<string>;
}

type Toml = Record<string, unknown>;
const table = (value: unknown): Toml =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Toml) : {};
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

export class CargoReader {
  private constructor() {}

  public static read(
    dir: string,
    source: string,
    files: ReadonlySet<string>,
  ): CrateInfo | null {
    let toml: Toml;
    try {
      toml = parseToml(source) as Toml;
    } catch {
      return null;
    }
    const name = text(table(toml.package).name);
    if (!name) return null;
    const at = (path: string) => nodePath.posix.join(dir, path);
    const lib = at(text(table(toml.lib).path) ?? "src/lib.rs");
    const targets = new Set<string>();
    if (files.has(lib)) targets.add(lib);
    targets.add(at("src/main.rs"));
    targets.add(at(text(table(toml.package).build) ?? "build.rs"));
    for (const kind of ["bin", "test", "example", "bench"])
      for (const each of Array.isArray(toml[kind]) ? (toml[kind] as unknown[]) : []) {
        const path = text(table(each).path);
        if (path) targets.add(at(path));
      }
    // What Cargo finds by where it is: a file, or a folder with a `main.rs`.
    const inside = dir === "" ? "" : `${dir}/`;
    for (const file of files)
      if (
        file.startsWith(inside) &&
        /^(src\/bin|tests|examples|benches)\/([^/]+\.rs|[^/]+\/main\.rs)$/.test(
          file.slice(inside.length),
        )
      )
        targets.add(file);
    const dependencies = new Set<string>();
    for (const kind of ["dependencies", "dev-dependencies", "build-dependencies"])
      for (const [as, value] of Object.entries(table(toml[kind]))) {
        dependencies.add(as);
        const real = text(table(value).package);
        if (real) dependencies.add(real);
      }
    return {
      dir,
      name: (text(table(toml.lib).name) ?? name).replaceAll("-", "_"),
      lib: files.has(lib) ? lib : null,
      targets: [...targets].filter((path) => files.has(path)),
      dependencies,
    };
  }
}
