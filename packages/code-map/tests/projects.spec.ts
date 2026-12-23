import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Analyzer } from "../src/analyzer/index.js";
import type { GraphDocument } from "../src/graph/index.js";

const require = createRequire(import.meta.url);
const grammar = (name: string) => require.resolve(`tree-sitter-${name}/tree-sitter-${name}.wasm`);
const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// A project of these files, mapped.
async function map(files: Record<string, string>): Promise<GraphDocument> {
  const root = await mkdtemp(path.join(tmpdir(), "code-map-"));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  return Analyzer.run({
    repositories: [{ name: "app", root }],
    phpGrammar: grammar("php"),
    rustGrammar: grammar("rust"),
  });
}
const ties = (doc: GraphDocument, kind = "import") =>
  doc.edges.filter((edge) => edge.kind === kind).map((edge) => `${edge.from} -> ${edge.to}`).sort();
const routes = (doc: GraphDocument) =>
  doc.routes.map((route) => `${route.id} ${route.file} [${route.guards.join(",")}]`).sort();

describe("what starts a web project", () => {
  const page = {
    "package.json": '{"name":"app","type":"module"}',
    "index.html": '<div id="root"></div><script type="module" src="/src/main.tsx"></script>',
    "src/main.tsx": "import { App } from './App'\nvoid import('./later')\nnew Worker(new URL('./work.ts', import.meta.url))\nApp()",
    "src/App.tsx": "import type { Shape } from './shape'\nexport const App = (s?: Shape) => s",
    "src/shape.ts": "import { App } from './App'\nexport type Shape = ReturnType<typeof App>",
    "src/later.ts": "export const later = 1",
    "src/work.ts": "self.onmessage = () => {}",
    "src/nobody.ts": "export const nobody = 1",
  };
  it("follows the page's script, import() and new URL, and leaves only what nothing reaches", async () => {
    expect((await map(page)).insights.unusedFiles).toEqual(["src/nobody.ts"]);
  });
  it("makes no cycle of a type", async () => {
    expect((await map(page)).insights.cycles).toEqual([]);
  });
  it("finds every file of import.meta.glob", async () => {
    const doc = await map({
      ...page,
      "src/main.tsx": "export const pages = import.meta.glob('./pages/**/*.tsx')",
      "src/pages/a.tsx": "export default 1",
      "src/pages/deep/b.tsx": "export default 1",
    });
    expect(ties(doc)).toEqual(expect.arrayContaining(["src/main.tsx -> src/pages/a.tsx", "src/main.tsx -> src/pages/deep/b.tsx"]));
  });
});

describe("Rust", () => {
  it("follows mod, use and a workspace's crates, and makes no cycle of `mod`", async () => {
    const doc = await map({
      "Cargo.toml": '[workspace]\nmembers = ["engine", "app"]',
      "engine/Cargo.toml": '[package]\nname = "my-engine"\nversion = "0.1.0"',
      "engine/src/lib.rs": "pub mod jobs;\nmod store;\npub use store::Store;",
      "engine/src/jobs.rs": "use crate::store::{self, Store};\npub fn run(_: Store) {}",
      "engine/src/store.rs": "pub struct Store;\npub fn open() {}",
      "engine/src/forgotten.rs": "pub fn gone() {}",
      "app/Cargo.toml": '[package]\nname = "app"\nversion = "0.1.0"\n[dependencies]\nmy-engine = { path = "../engine" }',
      "app/src/main.rs": "#[path = \"odd/name.rs\"]\nmod odd;\nuse my_engine::{jobs::run, Store};\nfn main() { run(Store); odd::it(); }",
      "app/src/odd/name.rs": "pub fn it() {}",
    });
    expect(ties(doc, "declare")).toEqual([
      "app/src/main.rs -> app/src/odd/name.rs",
      "engine/src/lib.rs -> engine/src/jobs.rs",
      "engine/src/lib.rs -> engine/src/store.rs",
    ]);
    expect(ties(doc)).toEqual(expect.arrayContaining(["engine/src/jobs.rs -> engine/src/store.rs", "app/src/main.rs -> engine/src/jobs.rs"]));
    expect(doc.insights.unusedFiles).toEqual(["engine/src/forgotten.rs"]);
    expect(doc.insights.cycles).toEqual([]);
    expect(doc.insights.unusedExports).toEqual([]);
    expect(doc.unresolved).toEqual([]);
  });
});

// As in the official starters: laravel/rust (2b82562) and laravel/laravel-rust-flux-react (83ece10).
describe("Laravel Rust", () => {
  it("reads routes through groups and guards, and links a handler to its page", async () => {
    const doc = await map({
      "Cargo.toml": '[package]\nname = "site"\nversion = "0.1.0"\n[lib]\nname = "app"\n[dependencies]\nlaravel-rust = "0.5"',
      "src/lib.rs": "pub mod app;\npub mod http;\npub mod routes;",
      "src/main.rs": "fn main() { app::app::build(); }",
      "src/app.rs": "use crate::routes;\npub fn build() -> Application { Application::configure().with_routing(|routing, _| { routing.web(routes::web::routes).api(routes::api::routes); }).create() }",
      "src/routes/mod.rs": "pub mod api;\npub mod web;",
      "src/routes/api.rs": 'pub fn routes(route: &mut Router) { route.get("/version", version); }\nasync fn version() -> &\'static str { "1" }',
      "src/routes/web.rs": 'use crate::http::handlers::{dashboard, welcome};\npub fn routes(route: &mut Router) {\n    route.get("/", welcome::show);\n    route.middleware(Authenticate).group(|route| {\n        route.get("/dashboard", dashboard::show);\n    });\n}',
      "src/http/mod.rs": "pub mod handlers;",
      "src/http/handlers/mod.rs": "pub mod dashboard;\npub mod welcome;",
      "src/http/handlers/welcome.rs": 'pub async fn show() -> Response { inertia::render("Welcome", ()) }',
      "src/http/handlers/dashboard.rs": 'pub async fn show() -> Response { inertia::render("Dashboard", ()) }',
      "resources/js/pages/Welcome.tsx": "export default () => null",
      "resources/js/pages/Dashboard.tsx": "export default () => null",
    });
    expect(routes(doc)).toEqual([
      "GET / src/http/handlers/welcome.rs []",
      "GET /api/version src/routes/api.rs []",
      "GET /dashboard src/http/handlers/dashboard.rs [Authenticate]",
    ]);
    expect(ties(doc, "render")).toEqual([
      "src/http/handlers/dashboard.rs -> resources/js/pages/Dashboard.tsx",
      "src/http/handlers/welcome.rs -> resources/js/pages/Welcome.tsx",
    ]);
  });
});

describe("Laravel", () => {
  const app = {
    "composer.json": '{"require":{"laravel/framework":"^12"},"autoload":{"psr-4":{"App\\\\":"app/"},"files":["app/helpers.php"]}}',
    "app/helpers.php": "<?php function money() {}",
    "app/Http/Controllers/OrderController.php":
      "<?php\nnamespace App\\Http\\Controllers;\nuse App\\Services\\Orders;\nclass OrderController {\n  public function __construct(private Orders $orders) {}\n  public function index() { return Inertia::render('Orders/Index'); }\n}",
    "app/Services/Orders.php": "<?php\nnamespace App\\Services;\nclass Orders { public function __construct(private Prices $prices) {} }",
    "app/Services/Prices.php": "<?php\nnamespace App\\Services;\nclass Prices {}",
    "app/Services/Old.php": "<?php\nnamespace App\\Services;\nclass Old {}",
    "resources/js/Pages/Orders/Index.tsx": "export default () => null",
    "bootstrap/app.php":
      "<?php\nuse Illuminate\\Support\\Facades\\Route;\nreturn Application::configure()->withRouting(web: __DIR__.'/../routes/web.php', api: __DIR__.'/../routes/api.php', then: function () {\n  Route::middleware('auth')->prefix('admin')->group(base_path('routes/admin.php'));\n})->create();",
    "routes/web.php": "<?php\nforeach (['shop', 'store'] as $p) { Route::get(\"/{$p}/orders\", [\\App\\Http\\Controllers\\OrderController::class, 'index']); }",
    "routes/api.php": "<?php\nRoute::get('/orders', [\\App\\Http\\Controllers\\OrderController::class, 'index'])->middleware('auth:sanctum');",
    "routes/admin.php": "<?php\nRoute::get('/orders', [\\App\\Http\\Controllers\\OrderController::class, 'index']);",
  };
  it("mounts route files where the app does, and reads a loop over names", async () => {
    const at = "app/Http/Controllers/OrderController.php";
    expect(routes(await map(app))).toEqual([
      `GET /admin/orders ${at} [auth]`,
      `GET /api/orders ${at} [auth:sanctum]`,
      `GET /shop/orders ${at} []`,
      `GET /store/orders ${at} []`,
    ]);
  });
  it("sees a class of the same namespace in a type, and calls only the rest unused", async () => {
    const doc = await map(app);
    expect(ties(doc)).toContain("app/Services/Orders.php -> app/Services/Prices.php");
    expect(ties(doc, "render")).toEqual(["app/Http/Controllers/OrderController.php -> resources/js/Pages/Orders/Index.tsx"]);
    expect(doc.insights.unusedFiles).toEqual(["app/Services/Old.php"]);
  });
  it("counts a route it can't read", async () => {
    const doc = await map({ ...app, "routes/web.php": "<?php\nRoute::get($path, fn () => 1);\nRoute::get(\"/{$path}/x\", fn () => 1);" });
    expect(doc.unreadRoutes.map((route) => route.line)).toEqual([2, 3]);
  });
});
