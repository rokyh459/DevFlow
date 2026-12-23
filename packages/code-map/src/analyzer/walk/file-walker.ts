import { readdir, readFile, stat } from "node:fs/promises";
import nodePath from "node:path";
import { Glob } from "./glob.js";

export interface WalkedFile {
  readonly local: string;
  readonly absolute: string;
  readonly size: number;
  readonly mtime: number;
}

interface Rules {
  // The folder the patterns are written in, `""` at the root.
  readonly dir: string;
  readonly globs: readonly Glob[];
}

const byPath = (a: WalkedFile, b: WalkedFile) => (a.local < b.local ? -1 : a.local > b.local ? 1 : 0);

// Every file under a root that a scan reads, minus the ignore list and what `.gitignore` files
// name. Files over the size cap are skipped: at that size it is a bundle or generated.
export class FileWalker {
  public static readonly EXTENSIONS = [
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".php",
    ".rs",
  ];
  private static readonly MAX_BYTES = 1_000_000;
  // Never source, whatever the ignore list says.
  private static readonly ALWAYS = [".git", "node_modules", "vendor"];
  // What a tool writes beside its own file: `storage` is Laravel's only next to `artisan`, and
  // a plain name for a source folder anywhere else.
  private static readonly BESIDE: Readonly<Record<string, readonly string[]>> = {
    artisan: ["storage", "bootstrap/cache"],
    "Cargo.toml": ["target"],
  };

  private constructor() {}

  public static walk(root: string, ignore: readonly string[]): Promise<WalkedFile[]> {
    return FileWalker.find(root, ignore, (name) => FileWalker.isSource(name));
  }

  // Any file the predicate accepts by name, under the same ignore rules and size cap.
  public static async find(
    root: string,
    ignore: readonly string[],
    accept: (name: string) => boolean,
  ): Promise<WalkedFile[]> {
    const always = [...FileWalker.ALWAYS, ...ignore].map((pattern) => new Glob(pattern));
    const found: WalkedFile[] = [];
    const visit = async (dir: string, rules: readonly Rules[]): Promise<void> => {
      const entries = await readdir(nodePath.join(root, dir), { withFileTypes: true }).catch(
        () => [],
      );
      const own = entries.some((entry) => entry.name === ".gitignore" && entry.isFile())
        ? Glob.fromGitignore(
            await readFile(nodePath.join(root, dir, ".gitignore"), "utf8").catch(() => ""),
          )
        : [];
      const beside = entries.flatMap((entry) => FileWalker.BESIDE[entry.name] ?? []);
      const here = [
        ...rules,
        ...(own.length > 0 || beside.length > 0
          ? [{ dir, globs: [...own, ...beside.map((name) => new Glob(`/${name}`))] }]
          : []),
      ];
      const ignored = (local: string, directory: boolean) =>
        Glob.any(always, local, directory) ||
        here.some((rule) =>
          Glob.any(rule.globs, rule.dir === "" ? local : local.slice(rule.dir.length + 1), directory),
        );
      const folders: string[] = [];
      await Promise.all(
        entries.map(async (entry) => {
          const local = dir === "" ? entry.name : `${dir}/${entry.name}`;
          if (entry.isSymbolicLink()) return;
          if (entry.isDirectory()) {
            if (!ignored(local, true)) folders.push(local);
            return;
          }
          if (!entry.isFile() || !accept(entry.name) || ignored(local, false)) return;
          const absolute = nodePath.join(root, local);
          const info = await stat(absolute).catch(() => null);
          if (info && info.size <= FileWalker.MAX_BYTES)
            found.push({ local, absolute, size: info.size, mtime: Math.round(info.mtimeMs) });
        }),
      );
      for (const folder of folders) await visit(folder, here);
    };
    await visit("", []);
    return found.sort(byPath);
  }

  public static isSource(name: string): boolean {
    if (name.endsWith(".d.ts") || name.endsWith(".d.mts") || name.endsWith(".d.cts")) return false;
    if (/\.min\.[cm]?js$/.test(name)) return false;
    return FileWalker.EXTENSIONS.some((extension) => name.endsWith(extension));
  }
}
