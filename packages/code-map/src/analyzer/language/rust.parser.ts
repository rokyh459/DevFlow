import { createRequire, Language, Parser, type SyntaxNode, type Tree } from "../import.js";
import type { ImportRef, RustFile, RustUse } from "../model/index.js";

export interface RustParse {
  readonly rust: RustFile;
  readonly imports: readonly ImportRef[];
  readonly exports: readonly string[];
}

const ITEMS = new Set([
  "function_item",
  "struct_item",
  "enum_item",
  "union_item",
  "trait_item",
  "type_item",
  "const_item",
  "static_item",
  "macro_definition",
]);
const HEADS = new Set(["crate", "self", "super"]);

// Rust through tree-sitter's WASM grammar. What a file refers to is read from its `use` lines
// and from paths in the code; where a path leads is the resolver's to say.
export class RustParser {
  private static parser: Parser | null = null;

  private constructor() {}

  public static async init(grammar?: string): Promise<void> {
    if (RustParser.parser) return;
    await Parser.init();
    const path =
      grammar ?? createRequire(import.meta.url).resolve("tree-sitter-rust/tree-sitter-rust.wasm");
    const parser = new Parser();
    parser.setLanguage(await Language.load(path));
    RustParser.parser = parser;
  }

  public static parse(text: string): RustParse {
    if (!RustParser.parser) throw new Error("RustParser.init() has not run");
    const tree = RustParser.parser.parse(text) as Tree;
    const uses: RustUse[] = [];
    const modules: { name: string; inside: readonly string[]; path: string | null }[] = [];
    const inline = new Set<string>();
    const imports: ImportRef[] = [];
    const exports: string[] = [];
    const said = new Set<string>();

    const refer = (path: string, node: SyntaxNode, more: Partial<ImportRef> = {}) => {
      if (said.has(path)) return;
      said.add(path);
      imports.push({
        specifier: path,
        names: [path.split("::").pop() ?? path],
        line: node.startPosition.row + 1,
        ...more,
      });
    };

    const visit = (node: SyntaxNode, inside: readonly string[], top: boolean): void => {
      let attribute: string | null = null;
      for (const child of node.namedChildren) {
        if (!child) continue;
        if (child.type === "attribute_item") {
          attribute = /^#\[\s*path\s*=\s*"([^"]+)"/.exec(child.text)?.[1] ?? attribute;
          continue;
        }
        const isPublic = child.namedChildren.some((each) => each?.type === "visibility_modifier");
        if (child.type === "mod_item") {
          const name = child.childForFieldName("name")?.text ?? "";
          const body = child.childForFieldName("body");
          if (body) {
            inline.add(name);
            visit(body, [...inside, name], false);
          } else {
            modules.push({ name, inside, path: attribute });
            imports.push({
              specifier: ["self", ...inside, name].join("::"),
              names: ["*"],
              line: child.startPosition.row + 1,
              declares: true,
            });
          }
        } else if (child.type === "use_declaration") {
          const argument = child.childForFieldName("argument");
          for (const each of argument ? RustParser.expand(argument, []) : []) {
            const path = RustParser.lift(each.path, inside);
            uses.push({ alias: each.alias, path, public: isPublic, glob: each.glob });
            refer(path, child);
          }
        } else {
          if (top && isPublic && ITEMS.has(child.type)) {
            const name = child.childForFieldName("name")?.text;
            if (name) exports.push(name);
          }
          if (child.type === "scoped_identifier" || child.type === "scoped_type_identifier") {
            const path = RustParser.plain(child);
            if (path) refer(RustParser.lift(path, inside), child, { implicit: true });
          } else if (child.type === "token_tree") {
            // Inside a macro there is no syntax to read, only words.
            for (const [path] of child.text.matchAll(/\b(?:crate|self|super)(?:::\w+)+/g))
              refer(RustParser.lift(path.split("::"), inside), child, { implicit: true });
          }
          visit(child, inside, false);
        }
        attribute = null;
      }
    };
    visit(tree.rootNode, [], true);
    return { rust: { tree, root: tree.rootNode, uses, modules, inline }, imports, exports };
  }

  // `a::{self, b as c, d::*}` as one path each.
  private static expand(
    node: SyntaxNode,
    before: readonly string[],
  ): { alias: string; path: readonly string[]; glob: boolean }[] {
    if (node.type === "use_list")
      return node.namedChildren.flatMap((each) => (each ? RustParser.expand(each, before) : []));
    if (node.type === "scoped_use_list") {
      const path = node.childForFieldName("path");
      const list = node.childForFieldName("list");
      return list
        ? RustParser.expand(list, [...before, ...(path ? RustParser.segments(path) : [])])
        : [];
    }
    if (node.type === "use_as_clause") {
      const path = node.childForFieldName("path");
      const alias = node.childForFieldName("alias")?.text ?? "_";
      return path ? [{ alias, path: RustParser.join(before, path), glob: false }] : [];
    }
    if (node.type === "use_wildcard") {
      const path = node.namedChild(0);
      return [{ alias: "*", path: path ? RustParser.join(before, path) : before, glob: true }];
    }
    const path = RustParser.join(before, node);
    return [{ alias: path[path.length - 1] ?? "", path, glob: false }];
  }

  // `self` at the end of a list is what the list is of.
  private static join(before: readonly string[], node: SyntaxNode): readonly string[] {
    const own = RustParser.segments(node);
    return before.length > 0 && own.length === 1 && own[0] === "self" ? before : [...before, ...own];
  }

  private static segments(node: SyntaxNode): string[] {
    return node.text.split("::").map((each) => each.trim()).filter((each) => each !== "");
  }

  // A path of plain names; `<T as Trait>::x` and `Vec::<u8>::new` lead nowhere in the project.
  private static plain(node: SyntaxNode): string[] | null {
    const parts = RustParser.segments(node);
    return parts.length > 1 && parts.every((part) => /^\w+$/.test(part)) ? parts : null;
  }

  // A path from inside an inline module, as the file itself would write it.
  private static lift(path: readonly string[], inside: readonly string[]): string {
    const rest = [...path];
    const stack = [...inside];
    if (stack.length === 0 || !HEADS.has(rest[0] ?? "") || rest[0] === "crate") return rest.join("::");
    if (rest[0] === "self") rest.shift();
    while (rest[0] === "super" && stack.length > 0) {
      rest.shift();
      stack.pop();
    }
    return (rest[0] === "super" ? rest : ["self", ...stack, ...rest]).join("::");
  }
}
