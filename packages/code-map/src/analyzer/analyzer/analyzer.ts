import {
  GRAPH_VERSION,
  type GraphCall,
  type GraphDocument,
  type GraphEdge,
  type GraphFile,
  type GraphFramework,
  type GraphLanguage,
  type GraphRoute,
  type HttpMethod,
  nodePath,
  readFile,
} from "../import.js";
import { InsightBuilder } from "../insight/index.js";
import { PhpParser, RustParser, TypescriptParser } from "../language/index.js";
import { CallExtractor, RouteMatcher } from "../match/index.js";
import type { ParsedFile } from "../model/index.js";
import { RouteSource, type SourcedRoute } from "../openapi/index.js";
import {
  type FrameworkPlugin,
  LaravelPlugin,
  LaravelRustPlugin,
  NestjsPlugin,
  NextjsPlugin,
  type PluginContext,
  TanstackStartPlugin,
} from "../plugin/index.js";
import { PhpResolver, RustResolver, SourceProbe, TypescriptResolver } from "../resolve/index.js";
import { RoleClassifier } from "../role/index.js";
import { Inputs } from "./inputs.js";
import { FileWalker, Glob, type WalkedFile } from "../walk/index.js";
import { EntryFinder, type RepositoryLayout, RepositoryLayoutReader } from "../workspace/index.js";

export interface AnalyzedRepository {
  // As it appears in the document, `owner/name` for a GitHub repository.
  readonly name: string;
  readonly root: string;
  readonly commit?: string | null;
  readonly branch?: string | null;
}

export interface AnalyzeOptions {
  readonly repositories: readonly AnalyzedRepository[];
  // Added to the defaults, `.gitignore`-shaped.
  readonly ignore?: readonly string[];
  // A project's `settings.tsconfigPath`: one tsconfig for every file instead of the nearest.
  readonly tsconfigPath?: string | null;
  // `tree-sitter-php.wasm`, for a bundled host that ships it beside itself.
  readonly phpGrammar?: string;
  readonly rustGrammar?: string;
  // How many of the files were read, for whoever waits.
  readonly progress?: (read: number, total: number) => void;
  readonly version?: string;
  readonly now?: () => Date;
}

interface MutableRoute {
  method: HttpMethod;
  path: string;
  local: string;
  line: number;
  guards: string[];
  framework: GraphFramework;
  source: GraphRoute["source"];
}


// The page a handler shows, by its name: `Inertia::render('Posts/Index')`, `route.inertia("/", "Home")`.
const PAGE =
  /\b[Ii]nertia(?:::render)?\(\s*['"]([\w/.-]+)['"]|(?:::|\.)inertia\(\s*['"][^'"]*['"]\s*,\s*['"]([\w/.-]+)['"]/g;
const READ_AT_ONCE = 32;

const PLUGINS: readonly FrameworkPlugin[] = [
  new NestjsPlugin(),
  new NextjsPlugin(),
  new TanstackStartPlugin(),
  new LaravelPlugin(),
  new LaravelRustPlugin(),
];

// Reads one or more repositories and produces the `GraphDocument` a scan uploads. Source is
// read here and nowhere else; what leaves is paths, names, lines and counts.
export class Analyzer {
  private constructor() {}

  public static async run(options: AnalyzeOptions): Promise<GraphDocument> {
    const started = performance.now();
    const multi = options.repositories.length > 1;
    const files: GraphFile[] = [];
    const edges = new Map<string, GraphEdge>();
    const unresolved: GraphDocument["unresolved"] = [];
    const unreadRoutes: GraphDocument["unreadRoutes"] = [];
    const coverage = { resolved: 0, total: 0 };
    const routes: (MutableRoute & { repository: string; prefix?: string })[] = [];
    const frameworks = new Map<string, { id: GraphFramework; repository: string }>();
    const entries = new Set<string>();
    const judged = new Set<string>();
    const parsedAll: { repository: string; prefix: string; file: ParsedFile }[] = [];

    for (const repository of options.repositories) {
      const prefix = multi ? `${repository.name.split("/").pop() ?? repository.name}/` : "";
      const inputs = await Inputs.of(repository.root, options.ignore);
      const walked = inputs.filter((file) => FileWalker.isSource(nodePath.posix.basename(file.local)));
      const locals = new Set(walked.map((file) => file.local));
      const layout = await RepositoryLayoutReader.read(
        repository.root,
        inputs.map((file) => file.local),
        locals,
      );
      if (walked.some((file) => file.local.endsWith(".php")))
        await PhpParser.init(options.phpGrammar);
      if (walked.some((file) => file.local.endsWith(".rs")))
        await RustParser.init(options.rustGrammar);

      const parsed = new Map<string, ParsedFile>();
      for (let at = 0; at < walked.length; at += READ_AT_ONCE) {
        const some = walked.slice(at, at + READ_AT_ONCE);
        // One that went away since the walk is left out, as if it had gone before.
        const texts = await Promise.all(
          some.map((file) => readFile(file.absolute, "utf8").catch(() => null)),
        );
        some.forEach((file, index) => {
          const text = texts[index];
          if (typeof text === "string")
            parsed.set(file.local, Analyzer.parse(repository.name, prefix, file, text, layout));
        });
        options.progress?.(Math.min(at + READ_AT_ONCE, walked.length), walked.length);
      }

      const tsResolver = new TypescriptResolver(
        repository.root,
        locals,
        layout.packages,
        options.tsconfigPath ?? null,
      );
      const phpResolver = new PhpResolver(locals, layout.composers);
      const rustResolver = new RustResolver(parsed, layout.crates);
      const resolve = (file: ParsedFile, specifier: string) =>
        file.language === "php"
          ? phpResolver.resolve(file.local, specifier)
          : file.language === "rust"
            ? rustResolver.resolve(file.local, specifier)
            : tsResolver.resolve(file.local, specifier);
      const context: PluginContext = {
        files: parsed,
        resolve: (file, specifier) => {
          const result = resolve(file, specifier);
          return result.kind === "file" ? result.local : null;
        },
        locate: (file, path) => rustResolver.find(file.local, path),
        unread: (file, line) => void unreadRoutes.push({ file: prefix + file.local, line }),
      };

      const probe = new SourceProbe(locals);
      const active = (file: ParsedFile) => Analyzer.pluginsFor(file, layout);
      const repositoryRoutes = new Map<
        FrameworkPlugin,
        (MutableRoute & { repository: string })[]
      >();
      const packageHasEntry = new Set<string>();

      for (const file of parsed.values()) {
        const plugins = active(file);
        for (const plugin of plugins)
          frameworks.set(`${plugin.id}:${repository.name}`, {
            id: plugin.id,
            repository: repository.name,
          });
        file.role =
          plugins.map((plugin) => plugin.classify?.(file) ?? null).find((role) => role !== null) ??
          RoleClassifier.classify(file.local);
        if (
          plugins.some((plugin) => plugin.isEntry?.(file)) ||
          ["test", "config", "migration", "view"].includes(file.role)
        ) {
          entries.add(file.path);
          packageHasEntry.add(file.packageDir);
        }

        for (const ref of file.imports) {
          if (ref.glob) {
            for (const local of Analyzer.matching(file.local, ref.specifier, locals))
              if (local !== file.local)
                Analyzer.addEdge(edges, {
                  from: file.path,
                  to: prefix + local,
                  kind: "import",
                  certain: true,
                  lazy: true,
                  names: ["*"],
                });
            continue;
          }
          const inString = ref.implicit === true && ref.lazy === true;
          const result = inString
            ? Analyzer.mentioned(file, ref.specifier, probe)
            : resolve(file, ref.specifier);
          if (result.kind === "external") continue;
          if (!ref.implicit) {
            coverage.total += 1;
            if (result.kind !== "unresolved") coverage.resolved += 1;
          }
          if (result.kind === "unresolved" && !ref.implicit)
            unresolved.push({ from: file.path, specifier: ref.specifier.slice(0, 1024) });
          if (result.kind === "file" && result.local !== file.local) {
            Analyzer.addEdge(edges, {
              from: file.path,
              to: prefix + result.local,
              kind: ref.declares ? "declare" : "import",
              certain: result.certain,
              ...(ref.lazy ? { lazy: true } : {}),
              names: [...ref.names],
            });
          }
        }
        for (const plugin of plugins) {
          for (const inject of plugin.injects?.(file, context) ?? []) {
            Analyzer.addEdge(edges, {
              from: file.path,
              to: prefix + inject.to,
              kind: "inject",
              certain: true,
            });
          }
          for (const route of plugin.routes?.(file, context) ?? []) {
            const list = repositoryRoutes.get(plugin) ?? [];
            list.push({
              repository: repository.name,
              method: route.method,
              path: route.path,
              local: route.handler?.local ?? file.local,
              line: route.handler?.line ?? route.line,
              guards: [...route.guards],
              framework: plugin.id,
              source: "static",
            });
            repositoryRoutes.set(plugin, list);
          }
        }
        if ((file.language === "typescript" || file.language === "javascript") && Analyzer.dependsOn(file, layout, "react")) {
          frameworks.set(`react:${repository.name}`, { id: "react", repository: repository.name });
        }
      }

      // Package entry points from `package.json`, mapped to the source files they name.
      for (const info of layout.packages) {
        for (const entry of info.entries) {
          const found = probe.find(
            entry.replace(/\/(dist|build|lib|out)\//, "/src/").replace(/\.d\.[cm]?ts$/, ""),
          );
          if (found) {
            entries.add(prefix + found);
            packageHasEntry.add(info.dir);
          }
        }
      }
      const starts = [
        ...(await EntryFinder.find(inputs, locals)),
        ...layout.crates.flatMap((crate) => crate.targets),
        ...layout.composers.flatMap((composer) => composer.files),
        // The page for errors is named by no handler, and others by a name put together.
        ...[...locals].filter((local) => /(^|\/)resources\/js\/[Pp]ages\//.test(local)),
      ];
      for (const local of starts) {
        const file = parsed.get(local);
        if (!file) continue;
        entries.add(file.path);
        packageHasEntry.add(file.packageDir);
      }
      for (const file of parsed.values())
        if (packageHasEntry.has(file.packageDir)) judged.add(file.path);

      // Inertia's pages, from the handler that shows one.
      const pages = new Map(
        [...locals].flatMap((local) => {
          const name = /(?:^|\/)resources\/js\/[Pp]ages\/(.+)\.[jt]sx?$/.exec(local)?.[1];
          return name ? [[name.toLowerCase(), local] as const] : [];
        }),
      );
      if (pages.size > 0)
        for (const file of parsed.values())
          if (file.language === "php" || file.language === "rust")
            for (const [, first, second] of file.text.matchAll(PAGE)) {
              const page = pages.get((first ?? second ?? "").replaceAll(".", "/").toLowerCase());
              if (page)
                Analyzer.addEdge(edges, {
                  from: file.path,
                  to: prefix + page,
                  kind: "render",
                  certain: true,
                });
            }

      for (const [plugin, list] of repositoryRoutes) {
        plugin.guard?.(
          list,
          [...parsed.values()].filter((file) => active(file).includes(plugin)),
        );
        routes.push(...list);
      }

      const backend = [...repositoryRoutes.keys()][0]?.id ?? "other";
      const openapi = await RouteSource.openapi(inputs);
      Analyzer.merge(routes, openapi, repository.name, backend, "openapi");
      for (const file of parsed.values()) {
        files.push({
          path: file.path,
          repository: repository.name,
          language: file.language,
          role: file.role,
          loc: file.loc,
          exports: [...file.exports].slice(0, 2_000),
        });
        parsedAll.push({ repository: repository.name, prefix, file });
      }
      // Locals are repository-relative until here; the document's paths carry the prefix.
      for (const route of routes) {
        if (route.repository !== repository.name || route.prefix !== undefined) continue;
        route.prefix = prefix;
        route.local = prefix + route.local;
      }
    }

    // One id per route; the first declaration of a duplicate wins.
    const graphRoutes: GraphRoute[] = [];
    const seen = new Set<string>();
    for (const route of routes) {
      const id = `${route.method} ${route.path}`;
      if (seen.has(id)) continue;
      seen.add(id);
      graphRoutes.push({
        id,
        method: route.method,
        path: route.path,
        file: route.local,
        line: route.line,
        framework: route.framework,
        guards: route.guards.slice(0, 50),
        source: route.source,
      });
    }

    const matcher = new RouteMatcher(graphRoutes);
    const calls: GraphCall[] = [];
    const byId = new Map(graphRoutes.map((route) => [route.id, route]));
    for (const { file } of parsedAll) {
      for (const call of CallExtractor.extract(file)) {
        const matched = matcher.match(call);
        calls.push({
          file: file.path,
          line: call.line,
          method: call.method,
          url: call.url,
          route: matched?.route.id ?? null,
          certain: matched?.certain ?? false,
        });
        const target = matched ? byId.get(matched.route.id)?.file : undefined;
        if (target && target !== file.path)
          Analyzer.addEdge(edges, {
            from: file.path,
            to: target,
            kind: "api",
            certain: matched?.certain ?? false,
          });
      }
    }

    const edgeList = [...edges.values()];
    const languages = new Map<GraphLanguage, number>();
    for (const file of files) languages.set(file.language, (languages.get(file.language) ?? 0) + 1);

    return {
      version: GRAPH_VERSION,
      meta: {
        analyzer: options.version ?? "0.1.0",
        generatedAt: (options.now?.() ?? new Date()).toISOString(),
        repositories: options.repositories.map((repository) => ({
          name: repository.name,
          commit: repository.commit ?? null,
          branch: repository.branch ?? null,
        })),
        timings: { totalMs: Math.round(performance.now() - started) },
      },
      languages: [...languages].map(([id, count]) => ({ id, files: count })),
      frameworks: [...frameworks.values()],
      files,
      edges: edgeList,
      unresolved,
      coverage,
      routes: graphRoutes,
      unreadRoutes,
      calls,
      insights: InsightBuilder.build(files, edgeList, graphRoutes, entries, judged),
    };
  }

  private static parse(
    repository: string,
    prefix: string,
    walked: { local: string; absolute: string },
    text: string,
    layout: RepositoryLayout,
  ): ParsedFile {
    const php = walked.local.endsWith(".php");
    const rust = walked.local.endsWith(".rs");
    const language: GraphLanguage = php
      ? "php"
      : rust
        ? "rust"
        : /\.[cm]?tsx?$/.test(walked.local)
        ? "typescript"
        : "javascript";
    const owner = php
      ? RepositoryLayoutReader.owner(layout.composers, walked.local)
      : rust
        ? RepositoryLayoutReader.owner(layout.crates, walked.local)
        : RepositoryLayoutReader.owner(layout.packages, walked.local);
    const base = {
      path: prefix + walked.local,
      local: walked.local,
      absolute: walked.absolute,
      repository,
      packageDir: owner?.dir ?? "",
      language,
      text,
      loc: text === "" ? 0 : text.split("\n").length,
      role: "source" as const,
    };
    if (php) {
      const parsed = PhpParser.parse(text);
      return {
        ...base,
        imports: parsed.imports,
        exports: parsed.exports,
        php: {
          tree: parsed.tree,
          root: parsed.root,
          namespace: parsed.namespace,
          uses: parsed.uses,
        },
      };
    }
    if (rust) {
      const parsed = RustParser.parse(text);
      return { ...base, imports: parsed.imports, exports: parsed.exports, rust: parsed.rust };
    }
    const parsed = TypescriptParser.parse(walked.local, text);
    return { ...base, imports: parsed.imports, exports: parsed.exports, typescript: parsed.ast };
  }

  private static dependsOn(file: ParsedFile, layout: RepositoryLayout, name: string): boolean {
    const owner = RepositoryLayoutReader.owner(layout.packages, file.local);
    return (
      owner?.dependencies.has(name) === true ||
      layout.packages.some((each) => each.dir === "" && each.dependencies.has(name))
    );
  }

  // A plugin applies to a file whose own package, or the repository root, depends on it.
  private static pluginsFor(file: ParsedFile, layout: RepositoryLayout): FrameworkPlugin[] {
    if (file.language === "php") {
      const composer = RepositoryLayoutReader.owner(layout.composers, file.local);
      const root = layout.composers.find((each) => each.dir === "");
      return PLUGINS.filter((plugin) =>
        plugin.composer?.some((name) => composer?.require.has(name) || root?.require.has(name)),
      );
    }
    if (file.language === "rust") {
      const crate = RepositoryLayoutReader.owner(layout.crates, file.local);
      return PLUGINS.filter((plugin) => plugin.cargo?.some((name) => crate?.dependencies.has(name)));
    }
    const owner = RepositoryLayoutReader.owner(layout.packages, file.local);
    const root = layout.packages.find((each) => each.dir === "");
    return PLUGINS.filter((plugin) =>
      plugin.npm?.some((name) => owner?.dependencies.has(name) || root?.dependencies.has(name)),
    );
  }

  // Ground truth beats reading: a sourced route replaces a static one with the same method
  // and path, keeping the static one's file, line and guards when it had them.
  private static merge(
    routes: (MutableRoute & { repository: string })[],
    sourced: readonly SourcedRoute[],
    repository: string,
    framework: GraphFramework,
    source: GraphRoute["source"],
  ): void {
    for (const route of sourced) {
      const existing = routes.find(
        (each) =>
          each.repository === repository &&
          each.method === route.method &&
          each.path === route.path,
      );
      if (existing) {
        existing.source = source;
        if (existing.guards.length === 0) existing.guards.push(...route.guards);
        continue;
      }
      routes.push({
        repository,
        method: route.method,
        path: route.path,
        local: route.local,
        line: route.line,
        guards: [...route.guards],
        framework,
        source,
      });
    }
  }

  // `./pages/**/*.tsx` from a file, or `/src/pages/*.tsx` from the root of its package.
  private static matching(from: string, pattern: string, locals: ReadonlySet<string>): string[] {
    const path = pattern.startsWith("/")
      ? pattern.slice(1)
      : nodePath.posix.join(nodePath.posix.dirname(from), pattern);
    if (pattern.startsWith("!") || path.startsWith("..")) return [];
    const glob = new Glob(`/${path.replace(/\{[^}]*\}/g, "*")}`);
    return [...locals].filter((local) => glob.matches(local, false));
  }

  // A path in a string: from the file, its package or the root. Nothing is wrong when it is none.
  private static mentioned(file: ParsedFile, path: string, probe: SourceProbe) {
    for (const dir of [nodePath.posix.dirname(file.local), file.packageDir, ""]) {
      const local = path.startsWith("/") ? path.slice(1) : nodePath.posix.join(dir, path);
      if (local.startsWith("..")) continue;
      const found = probe.exact(local);
      if (found) return { kind: "file" as const, local: found, certain: false };
    }
    return { kind: "external" as const };
  }

  // One edge per pair and kind; a second import of the same file adds its names.
  private static addEdge(edges: Map<string, GraphEdge>, edge: GraphEdge): void {
    const key = `${edge.kind}\u0000${edge.from}\u0000${edge.to}`;
    const held = edges.get(key);
    if (!held) {
      edges.set(key, edge);
      return;
    }
    const names = [...new Set([...(held.names ?? []), ...(edge.names ?? [])])].slice(0, 500);
    const { lazy: _, ...rest } = held;
    edges.set(key, {
      ...rest,
      // Needed at once by one of them is needed at once.
      ...(held.lazy && edge.lazy ? { lazy: true } : {}),
      certain: held.certain || edge.certain,
      ...(names.length > 0 ? { names } : {}),
    });
  }
}
