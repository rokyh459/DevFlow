import { nodePath } from "../import.js";
import { type ComposerInfo, RepositoryLayoutReader } from "../workspace/index.js";
import type { Resolution } from "./resolution.js";

// A class name to its file through composer's PSR-4 map, or a `require` path to a file. A
// name under no mapped prefix belongs to a vendor package, which coverage does not count.
export class PhpResolver {
  private readonly own = new Map<string, readonly (readonly [string, string])[]>();

  public constructor(
    private readonly files: ReadonlySet<string>,
    private readonly composers: readonly ComposerInfo[],
  ) {}

  // Two apps in one project both call theirs `App\\`: the file's own composer goes first.
  private psr4(from: string): readonly (readonly [string, string])[] {
    const owner = RepositoryLayoutReader.owner(this.composers, from);
    const key = owner?.dir ?? "\u0000";
    const held = this.own.get(key);
    if (held) return held;
    const map = [
      ...this.composers.filter((each) => each === owner),
      ...this.composers.filter((each) => each !== owner),
    ]
      .flatMap((composer) => composer.psr4)
      .sort((a, b) => b[0].length - a[0].length);
    this.own.set(key, map);
    return map;
  }

  public resolve(from: string, specifier: string): Resolution {
    if (/(^|\/)vendor\//.test(specifier)) return { kind: "external" };
    if (specifier.startsWith("./")) {
      const local = nodePath.posix.normalize(
        nodePath.posix.join(nodePath.posix.dirname(from), specifier),
      );
      return this.files.has(local)
        ? { kind: "file", local, certain: true }
        : { kind: "unresolved" };
    }
    for (const [prefix, dir] of this.psr4(from)) {
      if (!specifier.startsWith(prefix)) continue;
      const rest = specifier.slice(prefix.length).replaceAll("\\", "/");
      const local = nodePath.posix.normalize(nodePath.posix.join(dir, `${rest}.php`));
      if (this.files.has(local)) return { kind: "file", local, certain: true };
    }
    // `use App\Notifications;`: a namespace, which is a folder and no file.
    for (const [prefix, dir] of this.psr4(from)) {
      if (!`${specifier}\\`.startsWith(prefix)) continue;
      const folder = nodePath.posix.join(dir, specifier.slice(prefix.length).replaceAll("\\", "/"));
      for (const file of this.files) if (file.startsWith(`${folder}/`)) return { kind: "outside" };
    }
    return this.psr4(from).some(([prefix]) => specifier.startsWith(prefix))
      ? { kind: "unresolved" }
      : { kind: "external" };
  }
}
