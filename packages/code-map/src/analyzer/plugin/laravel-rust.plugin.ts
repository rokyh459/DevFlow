import type { HttpMethod, SyntaxNode } from "../import.js";
import type { ParsedFile } from "../model/index.js";
import type { FoundRoute, FrameworkPlugin, PluginContext } from "./framework-plugin.js";
import { RoutePath } from "./route-path.js";

/*
 * Laravel for Rust, a beta (0.x, checked against 0.5 in December 2026) that says its API may still
 * change: everything that is known of it is in this file. Its rules are in its own docs,
 * https://laravel.com/rust/docs/routing and /middleware.
 */

interface Scope {
  readonly prefix: string;
  readonly middleware: readonly string[];
}
interface Call {
  readonly name: string;
  readonly args: readonly SyntaxNode[];
  // `without_middleware::<Authenticate>()`: what is between the angle brackets.
  readonly types: readonly string[];
  readonly line: number;
}
interface Chain {
  // `route` in `route.get(…)`, or the macro in `resource!(photos).shallow()`.
  readonly start: SyntaxNode;
  readonly calls: readonly Call[];
}

const VERBS: Readonly<Record<string, readonly HttpMethod[]>> = {
  get: ["GET"],
  post: ["POST"],
  put: ["PUT"],
  patch: ["PATCH"],
  delete: ["DELETE"],
  options: ["OPTIONS"],
  any: ["ANY"],
  view: ["PAGE"],
  inertia: ["PAGE"],
};
const ACTIONS: readonly (readonly [string, readonly HttpMethod[], string, boolean])[] = [
  ["index", ["GET"], "", false],
  ["create", ["GET"], "/create", false],
  ["store", ["POST"], "", false],
  ["show", ["GET"], "", true],
  ["edit", ["GET"], "/edit", true],
  ["update", ["PUT", "PATCH"], "", true],
  ["destroy", ["DELETE"], "", true],
];
const GUARD = /auth|verified|signature|role|permission|guard|token/i;
const NOT_GUARD = /^(RedirectIfAuthenticated|PreventRequestForgery)$/;

export class LaravelRustPlugin implements FrameworkPlugin {
  public readonly id = "laravel-rust" as const;
  public readonly cargo = ["laravel-rust"];

  public routes(file: ParsedFile, context: PluginContext): readonly FoundRoute[] {
    if (!file.rust || !file.text.includes("Router")) return [];
    const routes: FoundRoute[] = [];
    for (const item of file.rust.root.namedChildren) {
      if (item?.type !== "function_item") continue;
      // `pub fn routes(route: &mut Router)`, whatever the two are called.
      const parameter = item
        .childForFieldName("parameters")
        ?.namedChildren.find((each) => /&\s*mut\s+(\w+::)*Router$/.test(each?.childForFieldName("type")?.text ?? ""));
      const body = item.childForFieldName("body");
      const name = parameter?.childForFieldName("pattern")?.text;
      if (!body || !name) continue;
      const own = item.childForFieldName("name")?.text ?? "";
      for (const prefix of LaravelRustPlugin.mounts(file, own, context))
        this.block(body, name, { prefix, middleware: [] }, file, context, routes);
    }
    return routes;
  }

  // Where `src/app.rs` puts a routes function: `routing.web(routes::web::routes)`. `api` adds
  // `/api`, or what `api_prefix` says. One that isn't named there is read where another passes its
  // router on to it.
  private static mounts(file: ParsedFile, name: string, context: PluginContext): readonly string[] {
    const found = new Set<string>();
    let named = false;
    for (const app of context.files.values()) {
      if (!app.rust || app.packageDir !== file.packageDir || !app.text.includes("with_routing")) continue;
      named = true;
      const api = /\.api_prefix\(\s*"([^"]*)"/.exec(app.text)?.[1] ?? "/api";
      for (const [, kind, path] of app.text.matchAll(/\.(web|api|routes)\(\s*((?:\w+::)*\w+)\s*\)/g)) {
        const at = context.locate(app, path as string);
        if (at?.local === file.local && at.item === name) found.add(kind === "api" ? api : "");
      }
    }
    return named ? [...found] : [""];
  }

  private block(
    node: SyntaxNode,
    router: string,
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
    out: FoundRoute[],
  ): void {
    for (const child of node.namedChildren) {
      if (!child || /comment$/.test(child.type)) continue;
      const expression = child.type === "expression_statement" ? child.namedChild(0) : child;
      if (!expression) continue;
      const chain = LaravelRustPlugin.chain(expression);
      if (chain?.start.type === "macro_invocation") {
        if (/(^|::)resource$/.test(chain.start.childForFieldName("macro")?.text ?? ""))
          this.resource(chain, scope, file, context, out);
      } else if (chain?.start.type === "identifier" && chain.start.text === router) {
        this.statement(chain, scope, file, context, out);
      } else if (/^(if_expression|else_clause|block|match_expression|match_block|match_arm|for_expression)$/.test(expression.type)) {
        this.block(expression, router, scope, file, context, out);
      } else if (expression.type === "call_expression") {
        // `admin::routes(route)`: a function of the project that goes on from here.
        this.passed(expression, router, scope, file, context, out);
      }
    }
  }

  private passed(
    node: SyntaxNode,
    router: string,
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
    out: FoundRoute[],
  ): void {
    const args = node.childForFieldName("arguments")?.namedChildren ?? [];
    if (!args.some((each) => each?.text.replace(/^&mut\s+/, "") === router)) return;
    const at = context.locate(file, node.childForFieldName("function")?.text ?? "");
    const body = at?.item ? LaravelRustPlugin.declared(context.files.get(at.local), at.item) : null;
    const target = at ? context.files.get(at.local) : undefined;
    const name = body
      ?.childForFieldName("parameters")
      ?.namedChildren.find((each) => /Router$/.test(each?.childForFieldName("type")?.text ?? ""))
      ?.childForFieldName("pattern")?.text;
    const inner = body?.childForFieldName("body");
    if (inner && name && target)
      this.block(inner, name, scope, target, context, out);
  }

  private statement(
    chain: Chain,
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
    out: FoundRoute[],
  ): void {
    const inner = LaravelRustPlugin.scoped(chain.calls, scope, file, context);
    const group = chain.calls.find((call) => call.name === "group");
    if (group) {
      const closure = group.args.find((arg) => arg.type === "closure_expression");
      const name = closure?.childForFieldName("parameters")?.namedChild(0)?.text.split(":")[0]?.trim();
      const body = closure?.childForFieldName("body");
      if (body && name) {
        if (body.type === "block") this.block(body, name, inner, file, context, out);
        else {
          const one = LaravelRustPlugin.chain(body);
          if (one) this.statement(one, inner, file, context, out);
        }
        return;
      }
      // `.group(admin::routes)`
      const path = group.args[0]?.text ?? "";
      const at = context.locate(file, path);
      const target = at ? context.files.get(at.local) : undefined;
      const item = at?.item ? LaravelRustPlugin.declared(target, at.item) : null;
      const router = item?.childForFieldName("parameters")?.namedChild(0)?.childForFieldName("pattern")?.text;
      const inside = item?.childForFieldName("body");
      if (target && router && inside) this.block(inside, router, inner, target, context, out);
      else context.unread(file, group.line);
      return;
    }
    const verb = chain.calls.find((call) => VERBS[call.name] || call.name === "on");
    // `redirect` and `fallback` answer too, but no code of the project's does.
    if (!verb) return;
    const on = verb.name === "on";
    const methods = on
      ? ([...(verb.args[0]?.text.matchAll(/Method::([A-Z]+)/g) ?? [])].map((each) => each[1]) as HttpMethod[])
      : (VERBS[verb.name] as readonly HttpMethod[]);
    const path = LaravelRustPlugin.string(verb.args[on ? 1 : 0]);
    if (path === null || methods.length === 0) return context.unread(file, verb.line);
    const handler = this.handler(verb.args[on ? 2 : 1], verb.line, file, context);
    for (const method of methods)
      out.push({
        method,
        path: RoutePath.join(inner.prefix, LaravelRustPlugin.path(path)),
        line: verb.line,
        guards: LaravelRustPlugin.guards(inner.middleware, handler.asks),
        handler: { local: handler.local, line: handler.line },
      });
  }

  // `resource!(photos::{index, show})`: the actions the module has a public function for.
  private resource(
    chain: Chain,
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
    out: FoundRoute[],
  ): void {
    const line = chain.start.startPosition.row + 1;
    const inside = chain.start.namedChildren.find((each) => each?.type === "token_tree")?.text.slice(1, -1).replace(/\s+/g, "") ?? "";
    const [, path, list] = /^((?:\w+::)*\w+?)(?:::\{([\w,]*)\})?$/.exec(inside) ?? [];
    const at = path ? context.locate(file, path) : null;
    const module = at && at.item === null ? context.files.get(at.local) : undefined;
    if (!path || !module) return context.unread(file, line);
    const only = list ? new Set(list.split(",")) : null;
    const actionsOf = (call: Call) =>
      new Set([...call.args.map((arg) => arg.text).join(" ").matchAll(/Action::(\w+)/g)].map((each) => (each[1] as string).toLowerCase()));
    const except = new Set(chain.calls.filter((call) => call.name === "except").flatMap((call) => [...actionsOf(call)]));
    const has = (name: string) => chain.calls.some((call) => call.name === name);
    const names = path.split("::").filter((name) => !["crate", "self", "super"].includes(name));
    const dashed = (name: string) => name.replaceAll("_", "-");
    const own = names[names.length - 1] as string;
    const above = names.slice(0, -1).map((name) => `/${dashed(name)}/{${LaravelRustPlugin.singular(name)}}`).join("");
    const base = LaravelRustPlugin.scoped(chain.calls, scope, file, context);
    for (const [action, methods, suffix, one] of ACTIONS) {
      if ((only && !only.has(action)) || except.has(action) || !module.exports.includes(action)) continue;
      const single = has("single");
      if (single && action === "index") continue;
      const root = one && has("shallow") ? `/${dashed(own)}` : `${above}/${dashed(own)}`;
      const uri = `${root}${one && !single ? `/{${LaravelRustPlugin.singular(own)}}` : ""}${suffix}`;
      let middleware = [...base.middleware];
      for (const call of chain.calls) {
        if (call.name === "middleware_for" && actionsOf(call).has(action))
          middleware.push(...LaravelRustPlugin.names(call.args[1], file, context));
        if (call.name === "without_middleware_for" && actionsOf(call).has(action))
          middleware = middleware.filter((name) => !call.types.includes(name));
      }
      const item = LaravelRustPlugin.declared(module, action);
      for (const method of methods)
        out.push({
          method,
          path: RoutePath.join(base.prefix, LaravelRustPlugin.path(uri)),
          line,
          guards: LaravelRustPlugin.guards(middleware, LaravelRustPlugin.asks(item)),
          handler: { local: module.local, line: item ? item.startPosition.row + 1 : 1 },
        });
    }
  }

  private handler(
    node: SyntaxNode | undefined,
    line: number,
    file: ParsedFile,
    context: PluginContext,
  ): { local: string; line: number; asks: boolean } {
    if (node && (node.type === "scoped_identifier" || node.type === "identifier")) {
      const at = node.type === "identifier" ? (context.locate(file, node.text) ?? { local: file.local, item: node.text }) : context.locate(file, node.text);
      const item = at?.item ? LaravelRustPlugin.declared(context.files.get(at.local), at.item) : null;
      if (at) return { local: at.local, line: item ? item.startPosition.row + 1 : 1, asks: LaravelRustPlugin.asks(item) };
    }
    return { local: file.local, line, asks: node?.type === "closure_expression" && LaravelRustPlugin.asks(node) };
  }

  // A handler that takes `Authenticated<User>` turns guests away; an `Option` of it doesn't.
  private static asks(item: SyntaxNode | null): boolean {
    const parameters = item?.childForFieldName("parameters")?.text ?? "";
    return /\bAuthenticated\s*</.test(parameters.replace(/Option\s*<\s*(\w+::)*Authenticated\s*</g, ""));
  }

  private static guards(middleware: readonly string[], asks: boolean): string[] {
    const names = middleware.filter((name) => GUARD.test(name) && !NOT_GUARD.test(name));
    return [...new Set([...names, ...(asks && !names.includes("Authenticate") ? ["Authenticated"] : [])])];
  }

  private static scoped(
    calls: readonly Call[],
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
  ): Scope {
    let { prefix, middleware } = scope;
    for (const call of calls) {
      if (call.name === "prefix")
        prefix = RoutePath.join(prefix, LaravelRustPlugin.path(LaravelRustPlugin.string(call.args[0]) ?? ""));
      if (call.name === "middleware")
        middleware = [...middleware, ...LaravelRustPlugin.names(call.args[0], file, context)];
      if (call.name === "without_middleware")
        middleware = middleware.filter((name) => !call.types.includes(name));
    }
    return { prefix, middleware };
  }

  // `Authenticate`, `(Authenticate, RequireVerifiedEmail)`, `ensure_role(Role::Admin)`,
  // `Authenticate::via::<ApiTokens>()`, or a function that makes a `MiddlewareGroup`.
  private static names(
    node: SyntaxNode | undefined,
    file: ParsedFile,
    context: PluginContext,
  ): string[] {
    if (!node) return [];
    if (node.type === "tuple_expression")
      return node.namedChildren.flatMap((each) => (each ? LaravelRustPlugin.names(each, file, context) : []));
    const known = /\bAuthenticate\b/.exec(node.text)?.[0];
    // `.optional()` lets guests through.
    if (known) return /\.optional\(\)/.test(node.text) ? [] : [known];
    const path = /^(?:\w+::)*\w+/.exec(node.text)?.[0] ?? "";
    if (node.type === "call_expression") {
      const at = context.locate(file, path) ?? { local: file.local, item: path };
      const item = at.item ? LaravelRustPlugin.declared(context.files.get(at.local), at.item) : null;
      if (item && /MiddlewareGroup/.test(item.childForFieldName("return_type")?.text ?? ""))
        return [...item.text.matchAll(/\.with\(\s*((?:\w+::)*)(\w+)/g)].map((each) => each[2] as string);
    }
    const name = path.split("::").filter((part) => part !== "new").pop();
    return name ? [name] : [];
  }

  private static chain(expression: SyntaxNode): Chain | null {
    const calls: Call[] = [];
    let node: SyntaxNode | null = expression;
    while (node?.type === "call_expression") {
      let callee: SyntaxNode | null = node.childForFieldName("function");
      let types: string[] = [];
      if (callee?.type === "generic_function") {
        types = (callee.childForFieldName("type_arguments")?.namedChildren ?? []).flatMap((each) =>
          each ? [each.text.split("::").pop() as string] : [],
        );
        callee = callee.childForFieldName("function");
      }
      if (callee?.type !== "field_expression") return null;
      const field = callee.childForFieldName("field");
      calls.unshift({
        name: field?.text ?? "",
        args: (node.childForFieldName("arguments")?.namedChildren ?? []).filter((each): each is SyntaxNode => !!each && !/comment$/.test(each.type)),
        types,
        line: (field ?? node).startPosition.row + 1,
      });
      node = callee.childForFieldName("value");
    }
    return node ? { start: node, calls } : null;
  }

  private static declared(file: ParsedFile | undefined, name: string): SyntaxNode | null {
    return (
      file?.rust?.root.namedChildren.find(
        (each) => each?.type === "function_item" && each.childForFieldName("name")?.text === name,
      ) ?? null
    );
  }

  private static string(node: SyntaxNode | undefined): string | null {
    if (node?.type !== "string_literal" && node?.type !== "raw_string_literal") return null;
    return node.namedChildren.filter((each) => each?.type === "string_content").map((each) => each?.text).join("");
  }

  // `{post:slug}` and `{*path}` as the other frameworks' paths are read.
  private static path(uri: string): string {
    return uri.replace(/\{(\w+):\w+\}/g, "{$1}").replace(/\{\*(\w+)\}/g, "[...$1]");
  }

  private static singular(name: string): string {
    if (/ies$/.test(name)) return name.replace(/ies$/, "y");
    if (/(ss|sh|ch|x|z)es$/.test(name)) return name.replace(/es$/, "");
    return /[^s]s$/.test(name) ? name.slice(0, -1) : name;
  }
}
