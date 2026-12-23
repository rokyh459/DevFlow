import { nodePath, readFile } from "../import.js";
import { SourceProbe } from "../resolve/source-probe.js";
import type { WalkedFile } from "../walk/index.js";
import { STARTS } from "./starts.js";

const SCRIPT = /<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
const PATH = /[\w@./-]+\.[cm]?[jt]sx?\b/g;

// The files something other than an import starts: a page's `<script>`, a browser extension's
// manifest, a `package.json` script, a Worker's config, and what is served as it is.
export class EntryFinder {
  private constructor() {}

  public static async find(
    files: readonly WalkedFile[],
    locals: ReadonlySet<string>,
  ): Promise<ReadonlySet<string>> {
    const probe = new SourceProbe(locals);
    const found = new Set<string>();
    const add = (path: string, ...dirs: readonly string[]) => {
      const clean = path.split(/[?#]/)[0]?.replace(/^\/+/, "") ?? "";
      if (clean === "" || /^[a-z]+:/i.test(path) || path.startsWith("//")) return;
      for (const dir of dirs) {
        const at = probe.find(nodePath.posix.join(dir, clean));
        if (at) {
          found.add(at);
          return;
        }
      }
    };
    await Promise.all(
      files.map(async (file) => {
        const name = nodePath.posix.basename(file.local);
        if (!STARTS.test(name)) return;
        const text = await readFile(file.absolute, "utf8").catch(() => "");
        const dir = nodePath.posix.dirname(file.local);
        const up = nodePath.posix.dirname(dir);
        if (/\.html?$/.test(name))
          for (const [, src] of text.matchAll(SCRIPT))
            add(src as string, dir, nodePath.posix.join(dir, "public"), up, "");
        else if (name === "package.json") {
          const scripts = /"scripts"\s*:\s*\{([^}]*)\}/.exec(text)?.[1] ?? "";
          for (const [path] of scripts.matchAll(PATH)) add(path, dir);
        } else if (name !== "manifest.json" || /"manifest_version"/.test(text))
          for (const [path] of text.matchAll(PATH))
            add(path, dir, nodePath.posix.join(dir, "src"), nodePath.posix.join(up, "public"), up);
      }),
    );
    // A file in `public/` is served by its name: who asks for it can't be seen from here.
    for (const local of locals) if (/(^|\/)public\/.+\.[cm]?js$/.test(local)) found.add(local);
    return found;
  }
}
