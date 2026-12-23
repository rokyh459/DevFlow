import type { HttpMethod, SyntaxNode } from "../import.js";
import { PhpParser } from "../language/index.js";
import type { ParsedFile } from "../model/index.js";
import type { FoundRoute, FrameworkPlugin, PluginContext } from "./framework-plugin.js";
import { RoutePath } from "./route-path.js";

interface Scope {
  readonly prefix: string;
  readonly middleware: readonly string[];
  readonly controller: string | null;
  // What a `foreach` around it gives its variable.
  readonly values: ReadonlyMap<string, string>;
}

const OPEN: Scope = { prefix: "", middleware: [], controller: null, values: new Map() };

interface Run {
  readonly context: PluginContext;
  readonly routes: FoundRoute[];
  readonly files: readonly ParsedFile[];
  // Routes files that were read, by the path they are at.
  readonly mounted: Set<string>;
  readonly depth: number;
}

interface Call {
  readonly name: string;
  readonly args: readonly SyntaxNode[];
  readonly line: number;
}

const VERBS: Readonly<Record<string, readonly HttpMethod[]>> = {
  get: ["GET"],
  post: ["POST"],
  put: ["PUT"],
  patch: ["PATCH"],
  delete: ["DELETE"],
  options: ["OPTIONS"],
  any: ["ANY"],
};

// The seven actions `Route::resource` makes, and which of them `apiResource` keeps.
const RESOURCE: readonly (readonly [string, HttpMethod, string, boolean])[] = [
  ["index", "GET", "", true],
  ["create", "GET", "/create", false],
  ["store", "POST", "", true],
  ["show", "GET", "/{id}", true],
  ["edit", "GET", "/{id}/edit", false],
  ["update", "PUT", "/{id}", true],
  ["destroy", "DELETE", "/{id}", true],
];

// Started by Laravel itself, by where it is or what it is called.
const ENTRY =
  /^(routes\/|lang\/|resources\/lang\/|app\/(Providers|Console|Policies|Listeners|Observers|Livewire|View\/Components|Filament|Nova)\/|app\/Http\/Kernel\.php|config\/|database\/|bootstrap\/|public\/index\.php|artisan$)/;
// The middleware that authenticates. Anything else on a route is not a guard.
const GUARD =
  /^(auth|can:|verified|sanctum|passport|jwt|signed|role(_or_permission)?:|permission:|abilit(y|ies):)|(^|\\)(Ensure|Require)?[A-Za-z]*(Auth|Authenticate|Authorize|Signature|Role|Permission)[A-Za-z]*$/;

// `routes/*.php` read through the syntax tree: verbs, `match`, resources, and groups by
// array or by chain (`prefix`, `middleware`, `controller`). `api.php` is under `/api`.
export class LaravelPlugin implements FrameworkPlugin {
  public readonly id = "laravel" as const;
  public readonly composer = ["laravel/framework"];

  public isEntry(file: ParsedFile): boolean {
    return ENTRY.test(LaravelPlugin.inProject(file));
  }

  public classify(file: ParsedFile) {
    return /^routes\/.+\.php$/.test(LaravelPlugin.inProject(file)) ? ("route" as const) : null;
  }

  // Every route of the project at once, on its first file: a routes file says little by itself.
  // Another may load it under a prefix and middleware, and then it isn't read on its own too.
  public routes(file: ParsedFile, context: PluginContext): readonly FoundRoute[] {
    let read = this.done.get(context);
    if (!read) this.done.set(context, (read = new Set()));
    if (!file.php || read.has(file.packageDir)) return [];
    read.add(file.packageDir);
    const routes: FoundRoute[] = [];
    const inside = [...context.files.values()].filter(
      (each) => each.php && each.packageDir === file.packageDir,
    );
    const at = (local: string) => inside.find((each) => LaravelPlugin.inProject(each) === local);
    const run: Run = { context, routes, files: inside, mounted: new Set(), depth: 0 };
    const start = [at("bootstrap/app.php"), ...inside.filter((each) => /^app\/Providers\//.test(LaravelPlugin.inProject(each)))];
    let api = "api";
    for (const each of start) {
      if (!each?.php) continue;
      api = /apiPrefix:\s*['"]([^'"]*)['"]/.exec(each.text)?.[1] ?? api;
      for (const node of PhpParser.descendants(each.php.root))
        if (node.type === "expression_statement" && node.namedChild(0) && LaravelPlugin.chain(node.namedChild(0) as SyntaxNode))
          this.statement(node.namedChild(0) as SyntaxNode, OPEN, each, run);
    }
    // `withRouting(api: …)` and older projects' providers both put `api.php` under `/api`.
    const app = at("bootstrap/app.php");
    const named = !!app && /withRouting\(/.test(app.text);
    for (const [name, prefix] of [["web", ""], ["api", api]] as const) {
      const own = at(`routes/${name}.php`);
      if (own && (named || !run.mounted.has(own.local))) this.mount(own, { ...OPEN, prefix }, run);
    }
    for (const each of inside) {
      const local = LaravelPlugin.inProject(each);
      if (/^routes\/.+\.php$/.test(local) && !/^routes\/(console|channels)\.php$/.test(local) && !run.mounted.has(each.local))
        this.mount(each, OPEN, run);
    }
    return routes;
  }

  private readonly done = new WeakMap<PluginContext, Set<string>>();

  private mount(file: ParsedFile, scope: Scope, run: Run): void {
    run.mounted.add(file.local);
    if (!file.php || run.depth > 8) return;
    this.statements(file.php.root, scope, file, { ...run, depth: run.depth + 1 });
  }

  // `base_path('routes/api.php')`, `__DIR__.'/auth.php'`: the routes file a path names.
  private static named(node: SyntaxNode, file: ParsedFile, run: Run): ParsedFile | null {
    const path = /['"]\/?([^'"]+\.php)['"]/.exec(node.text)?.[1]?.replace(/^(\.\.\/)+/, "");
    if (!path) return null;
    const own = LaravelPlugin.inProject(file);
    const beside = `${own.slice(0, own.lastIndexOf("/") + 1)}${path}`;
    const wanted = /base_path/.test(node.text) ? [path] : [beside, path];
    return (
      run.files.find((each) => wanted.includes(LaravelPlugin.inProject(each))) ?? null
    );
  }

  private statements(
    node: SyntaxNode,
    scope: Scope,
    file: ParsedFile,
    run: Run,
  ): void {
    for (const child of node.namedChildren) {
      if (!child) continue;
      if (child.type === "expression_statement") {
        const expression = child.namedChild(0);
        if (expression && /^(require|include)(_once)?_expression$/.test(expression.type)) {
          const other = LaravelPlugin.named(expression, file, run);
          if (other) this.mount(other, scope, run);
        } else if (expression) this.statement(expression, scope, file, run);
      } else if (child.type === "foreach_statement") {
        this.loop(child, scope, file, run);
      } else if (/^(compound_statement|if_statement|else_clause|else_if_clause|colon_block)$/.test(child.type)) {
        this.statements(child, scope, file, run);
      }
    }
  }

  // `foreach (['a', 'b'] as $prefix)`: once for each, when they are written out there.
  private loop(node: SyntaxNode, scope: Scope, file: ParsedFile, run: Run): void {
    const [list, name] = node.namedChildren;
    const body = node.childForFieldName("body") ?? node.namedChildren.find((each) => each?.type === "compound_statement");
    if (!list || !body) return;
    const values = LaravelPlugin.strings(list);
    for (const value of name?.type === "variable_name" && values.length > 0 ? values : [null])
      this.statements(
        body,
        value === null || !name ? scope : { ...scope, values: new Map([...scope.values, [name.text, value]]) },
        file,
        run,
      );
  }

  private statement(
    expression: SyntaxNode,
    scope: Scope,
    file: ParsedFile,
    run: Run,
  ): void {
    const { context, routes: out } = run;
    const chain = LaravelPlugin.chain(expression);
    if (!chain || chain.length === 0) return;
    const said = (node: SyntaxNode | undefined) => LaravelPlugin.said(node, scope.values);
    let inner: Scope = scope;
    let body: SyntaxNode | null = null;
    for (const call of chain) {
      if (call.name === "prefix")
        inner = {
          ...inner,
          prefix: RoutePath.join(inner.prefix, said(call.args[0]) ?? LaravelPlugin.unknown(call.args[0])),
        };
      if (call.name === "middleware")
        inner = {
          ...inner,
          middleware: [...inner.middleware, ...call.args.flatMap((arg) => LaravelPlugin.names(arg))],
        };
      if (call.name === "controller")
        inner = { ...inner, controller: LaravelPlugin.className(call.args[0]) ?? inner.controller };
      if (call.name === "group") {
        const options = call.args.find((arg) => arg.type === "array_creation_expression");
        if (options) inner = LaravelPlugin.groupOptions(options, inner);
        body =
          call.args.find(
            (arg) =>
              arg.type === "anonymous_function" ||
              arg.type === "arrow_function" ||
              arg.type === "anonymous_function_creation_expression",
          ) ?? null;
      }
    }
    if (body) {
      const block =
        body.childForFieldName("body") ??
        body.namedChildren.find((child) => child?.type === "compound_statement") ??
        null;
      if (block) this.statements(block, inner, file, run);
      return;
    }
    const group = chain.find((call) => call.name === "group");
    if (group) {
      const other = group.args.map((arg) => LaravelPlugin.named(arg, file, run)).find((each) => each);
      if (other) this.mount(other, inner, run);
      return;
    }

    const head = chain[0] as Call;
    const middleware = inner.middleware;
    const guards = () => middleware.filter((name) => GUARD.test(name));
    const verbs =
      VERBS[head.name] ??
      (head.name === "match"
        ? LaravelPlugin.strings(head.args[0]).flatMap((verb) => VERBS[verb.toLowerCase()] ?? [])
        : null);
    if (verbs) {
      const offset = head.name === "match" ? 1 : 0;
      const path = said(head.args[offset]);
      if (path === null) return context.unread(file, head.line);
      const handler = this.handler(head.args[offset + 1], inner, file, context) ?? { local: file.local, line: head.line };
      for (const method of verbs) {
        out.push({
          method,
          path: RoutePath.join(inner.prefix, path),
          line: head.line,
          guards: guards(),
          handler,
        });
      }
      return;
    }
    if (head.name === "resource" || head.name === "apiResource") {
      const name = said(head.args[0]);
      const controller = LaravelPlugin.className(head.args[1]);
      if (name === null) return context.unread(file, head.line);
      const only = chain.find((call) => call.name === "only");
      const except = chain.find((call) => call.name === "except");
      for (const [action, method, suffix, api] of RESOURCE) {
        if (head.name === "apiResource" && !api) continue;
        if (only && !LaravelPlugin.strings(only.args[0]).includes(action)) continue;
        if (except && LaravelPlugin.strings(except.args[0]).includes(action)) continue;
        const handler = (controller ? this.locate(controller, action, file, context) : null) ?? { local: file.local, line: head.line };
        out.push({
          method,
          path: RoutePath.join(inner.prefix, name, suffix),
          line: head.line,
          guards: guards(),
          handler,
        });
      }
    }
  }

  // `[UserController::class, 'index']`, `'UserController@index'`, or `'index'` inside a
  // `controller()` group. A closure's handler is the routes file itself.
  private handler(
    node: SyntaxNode | undefined,
    scope: Scope,
    file: ParsedFile,
    context: PluginContext,
  ) {
    if (!node) return null;
    if (node.type === "array_creation_expression") {
      const [first, second] = LaravelPlugin.elements(node).map((element) => element.value);
      const controller = LaravelPlugin.className(first);
      return controller
        ? this.locate(controller, LaravelPlugin.string(second) ?? "__invoke", file, context)
        : null;
    }
    const text = LaravelPlugin.string(node);
    if (text?.includes("@")) {
      const [controller, method] = text.split("@");
      return controller ? this.locate(controller, method ?? "__invoke", file, context) : null;
    }
    if (text && scope.controller) return this.locate(scope.controller, text, file, context);
    const invokable = LaravelPlugin.className(node);
    return invokable ? this.locate(invokable, "__invoke", file, context) : null;
  }

  private locate(controller: string, method: string, file: ParsedFile, context: PluginContext) {
    const php = file.php;
    const qualified = php ? PhpParser.qualify(controller, php.namespace, php.uses) : controller;
    const candidates = [qualified, `App\\Http\\Controllers\\${controller}`];
    for (const candidate of candidates) {
      const local = context.resolve(file, candidate);
      if (!local) continue;
      const target = context.files.get(local);
      const declaration = target?.php
        ? PhpParser.descendants(target.php.root).find(
            (node) =>
              node.type === "method_declaration" && node.childForFieldName("name")?.text === method,
          )
        : undefined;
      return { local, line: declaration ? declaration.startPosition.row + 1 : 1 };
    }
    return null;
  }

  // `Route::group(['prefix' => 'admin', 'middleware' => ['auth']], fn () => ...)`.
  private static groupOptions(array: SyntaxNode, scope: Scope): Scope {
    let next = scope;
    for (const { key, value } of LaravelPlugin.elements(array)) {
      const name = LaravelPlugin.string(key);
      if (name === "prefix")
        next = { ...next, prefix: RoutePath.join(next.prefix, LaravelPlugin.said(value, next.values) ?? LaravelPlugin.unknown(value)) };
      if (name === "middleware")
        next = { ...next, middleware: [...next.middleware, ...LaravelPlugin.names(value)] };
    }
    return next;
  }

  // `Route::a(...)->b(...)->c(...)` as `[a, b, c]`, or null when it does not start at `Route::`.
  private static chain(expression: SyntaxNode): Call[] | null {
    const calls: Call[] = [];
    let node: SyntaxNode | null = expression;
    while (node) {
      if (node.type === "member_call_expression") {
        calls.unshift(LaravelPlugin.call(node));
        node = node.childForFieldName("object");
      } else if (node.type === "scoped_call_expression") {
        const scope = node.childForFieldName("scope")?.text ?? "";
        if (!/(^|\\)Route$/.test(scope)) return null;
        calls.unshift(LaravelPlugin.call(node));
        return calls;
      } else {
        return null;
      }
    }
    return null;
  }

  private static call(node: SyntaxNode): Call {
    const args = node.childForFieldName("arguments");
    return {
      name: node.childForFieldName("name")?.text ?? "",
      args: (args?.namedChildren ?? []).flatMap((arg) => {
        const value = arg?.type === "argument" ? arg.namedChild(arg.namedChildCount - 1) : arg;
        return value ? [value] : [];
      }),
      line: node.startPosition.row + 1,
    };
  }

  private static elements(
    array: SyntaxNode,
  ): { key: SyntaxNode | undefined; value: SyntaxNode | undefined }[] {
    return array.namedChildren
      .filter((child): child is SyntaxNode => child?.type === "array_element_initializer")
      .map((element) => {
        const parts = element.namedChildren.filter((child): child is SyntaxNode => child !== null);
        return parts.length >= 2
          ? { key: parts[0], value: parts[1] }
          : { key: undefined, value: parts[0] };
      });
  }

  private static string(node: SyntaxNode | undefined): string | null {
    if (!node || (node.type !== "string" && node.type !== "encapsed_string")) return null;
    return node.namedChildren
      .filter(
        (child): child is SyntaxNode =>
          child?.type === "string_content" || child?.type === "string_value",
      )
      .map((child) => child.text)
      .join("");
  }

  // A text that may be put together: `'a'`, `$p`, `"/{$p}/orders"`, `$p.'/orders'`. Null when a
  // part of it isn't written out here.
  private static said(node: SyntaxNode | undefined, values: ReadonlyMap<string, string>): string | null {
    if (!node) return null;
    const known = values.get(node.text);
    if (known !== undefined) return known;
    const all = (nodes: readonly (SyntaxNode | null)[]) => {
      const parts = nodes.map((each) => LaravelPlugin.said(each ?? undefined, values));
      return parts.includes(null) ? null : parts.join("");
    };
    if (node.type === "string_content" || node.type === "string_value") return node.text;
    if (node.type === "string" || node.type === "encapsed_string") return all(node.namedChildren);
    if (node.type === "binary_expression" && node.childForFieldName("operator")?.text === ".")
      return all([node.childForFieldName("left"), node.childForFieldName("right")]);
    return node.type === "parenthesized_expression" ? all(node.namedChildren) : null;
  }

  // A prefix from elsewhere, as a placeholder: `config('app.admin_path')` is `:admin_path`.
  private static unknown(node: SyntaxNode | undefined): string {
    const word = /(\w+)\W*$/.exec(node?.text ?? "")?.[1];
    return word ? `:${word}` : "";
  }

  private static strings(node: SyntaxNode | undefined): string[] {
    if (!node) return [];
    if (node.type === "array_creation_expression") {
      return LaravelPlugin.elements(node).flatMap(({ value }) => {
        const text = LaravelPlugin.string(value);
        return text === null ? [] : [text];
      });
    }
    const text = LaravelPlugin.string(node);
    return text === null ? [] : [text];
  }

  // Middleware by its short name or its class: `'auth'`, `[EnsureRole::class, 'verified']`.
  private static names(node: SyntaxNode | undefined): string[] {
    const list = node?.type === "array_creation_expression" ? LaravelPlugin.elements(node).map((each) => each.value) : [node];
    return list.flatMap((each) => {
      const name = LaravelPlugin.string(each) ?? LaravelPlugin.className(each);
      // `'role:admin|'.$more`: the start says enough.
      const start = name ?? (each?.type === "binary_expression" ? LaravelPlugin.string(each.namedChild(0) ?? undefined) : null);
      return start ? [start] : [];
    });
  }

  private static className(node: SyntaxNode | undefined): string | null {
    if (node?.type !== "class_constant_access_expression") return null;
    const target = node.namedChild(0);
    return target && (target.type === "name" || target.type === "qualified_name")
      ? target.text
      : null;
  }

  private static inProject(file: ParsedFile): string {
    return file.packageDir === "" ? file.local : file.local.slice(file.packageDir.length + 1);
  }
}
