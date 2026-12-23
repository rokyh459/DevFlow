import { type HttpMethod, nodePath, parseYaml, readFile } from "../import.js";
import { RoutePath } from "../plugin/index.js";
import type { WalkedFile } from "../walk/index.js";
import { SPEC } from "./spec.js";

export interface SourcedRoute {
  readonly method: HttpMethod;
  readonly path: string;
  readonly local: string;
  readonly line: number;
  readonly guards: readonly string[];
}

const VERBS: readonly HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"];

// Routes an OpenAPI file in the repository declares.
export class RouteSource {
  private constructor() {}

  public static async openapi(files: readonly WalkedFile[]): Promise<SourcedRoute[]> {
    const routes: SourcedRoute[] = [];
    for (const file of files.filter((each) => SPEC.test(nodePath.posix.basename(each.local)))) {
      const text = await readFile(file.absolute, "utf8").catch(() => "");
      const spec = RouteSource.parse(text, file.local.endsWith(".json"));
      for (const [path, operations] of Object.entries(spec?.paths ?? {})) {
        const index = text.indexOf(path);
        const line = index === -1 ? 1 : text.slice(0, index).split("\n").length;
        for (const verb of Object.keys(operations ?? {})) {
          const method = verb.toUpperCase() as HttpMethod;
          if (!VERBS.includes(method)) continue;
          const operation = operations[verb] as { security?: unknown[] } | undefined;
          const guards =
            Array.isArray(operation?.security) && operation.security.length > 0 ? ["security"] : [];
          routes.push({ method, path: RoutePath.join(path), local: file.local, line, guards });
        }
      }
    }
    return routes;
  }

  private static parse(
    text: string,
    json: boolean,
  ): { paths?: Record<string, Record<string, unknown>> } | null {
    try {
      const value: unknown = json ? JSON.parse(text) : parseYaml(text);
      return value && typeof value === "object" ? value : null;
    } catch {
      return null;
    }
  }
}
