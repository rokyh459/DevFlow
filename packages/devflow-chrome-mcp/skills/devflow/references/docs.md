# Writing DevFlow docs

Every DevFlow doc looks the same because DevFlow draws it: you write **Markdown**, DevFlow shows it in its doc
reader (title, description, the text, "On this page" beside it). You never style a doc.
`doc_create` checks the template's sections and tells you what to fix.

**Format.** Docs are `format: "md"`. Use `"page"` only when the doc needs behaviour or a drawing Markdown can't
give: an interactive demo, a chart from data, a complex diagram. A page is a whole HTML page that runs in a sandbox;
read `references/pages.md` (or `guide({ topic: "pages" })`) before writing one, and keep `template: "blank"`.

**Title and description.** `title` is the doc's name; `description` is one sentence under it saying what the doc is
for. Don't repeat the title as a `#` heading in the body: the reader already shows it.

## Templates

Sections in this order, each a `## heading`. You may add more; you may not leave one out. Nothing to say? Say that in one line.

| `template` | Use it for | Required sections |
|---|---|---|
| `plan` | What a project will do, and in what order | Goal, Scope, Roadmap, Risks, Open questions |
| `spec` | How one feature should behave | Problem, Solution, Behaviour, Design, Acceptance |
| `architecture` | How a system fits together | Overview, Parts, Data flow, Constraints |
| `decision` | One choice, and why it was made | Context, Options, Decision, Consequences |
| `research` | What was found out, and how sure it is | Question, Findings, Sources, Recommendation |
| `report` | Where a project stands | Status, Done, Next, Problems |
| `blank` | Anything else | none |

## Example

```md
The app keeps working offline and catches up when the connection returns. Changes are stored on the device first.

## Goal

Someone on a train can do everything except sign in.

> [!NOTE]
> Sign-in needs GitHub, so it stays online-only.

## Scope

:::steps
### Store every change locally
Writes go to IndexedDB before anything else.

### Send them when the connection returns
One batch, oldest first.
:::

## Roadmap

::roadmap
```

## Markdown

GitHub's flavour: headings, lists, task lists (`- [ ]`, `- [x]`), tables, links, images, `inline code`, fenced code.
Raw HTML is shown as text, never run. On top of that, these blocks (the same syntax as remark-directive):

| Block | Write | For |
|---|---|---|
| Callout | `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` on the first line of a quote | One thing that must not be missed. At most one per section |
| Steps | `:::steps` with one `### heading` per step, closed by `:::` | Things done in order |
| Tabs | `::::tabs` around `:::tab{title="…"}` blocks, closed by `::::` | The same thing in a few variants (npm / pnpm, macOS / Linux) |
| Accordion | `:::accordion{title="…"}` … `:::` | Detail most readers can skip |
| Cards | `::::cards` around `:::card{title="…" href="…"}` with one line of text | A set of links to go on to |
| Code | ```` ```ts title="src/app.ts" ```` | Code, with a file name if it has one |
| Diagram | ```` ```mermaid ```` | How parts connect (see below) |
| Live roadmap | `::roadmap` on its own line | The project's phases and milestones, always current |
| Live tasks | `::tasks` or `::tasks{show="all" milestone="<id>"}` | The project's open (or all) tasks, always current |
| Attached image | `![caption](file:<doc id>)` | An image attached to the project (`doc_attach`) |
| Sized image | `::image{src="file:<doc id>" alt="caption" width="60"}` | The same, at a share of the page's width (20–99) |
| Video | `::video{src="file:<doc id>" width="80"}` | A video attached to the project (`doc_attach`, or `store: "drive"`), or one at an `https://` address |
| Embed | `::embed{src="https://…" width="80" height="420"}` | A YouTube, Vimeo or Loom video, a Figma file, a Google Doc, Sheet, Slides or Map, a CodePen, or any https page. `width` and `height` are optional |

A block closes on a line with the same number of colons it opened with, so the outer block of a nested pair
(`::::tabs`, `::::cards`) has one more colon than the inner ones.

```md
::::tabs
:::tab{title="npm"}
`npm install devflow`
:::
:::tab{title="pnpm"}
`pnpm add devflow`
:::
::::
```

**Live blocks.** `::roadmap` and `::tasks` always show the current state. Use them instead of copying milestones or
tasks into a doc, where they go stale.

**Diagrams** are flowcharts in Mermaid's form, up to 60 boxes:

```
flowchart LR
  A[Browser] --> B(Worker) -->|saves| C[(Database)]
  B -.-> D{Online?}
```

`LR` runs across (up to four steps; longer ones are drawn down the page), `TD` runs down. `[box]` `(rounded)` `{choice}` `[(store)]`; `-->` `---` `-.->`. Labels of one to four
words. Colour a few boxes when it means something: `class A,B green` (`blue`, `green`, `amber`, `red`).
DevFlow draws it as an Excalidraw drawing the person can move around and sketch on; you never place anything. For anything else, use a table or steps, or a page.

**Changing a diagram.** In a doc you read, each drawing is such a block, with which drawing it is on its first line:

````
```mermaid drawing="01J…" rev="k3x9a" title="How it fits"
flowchart LR
  A[Browser] --> bX4f2[Their new box]
  %% also in the drawing, kept as it is: 2 sketches; text “ask Ana”
```
````

Leave the first line as it is and edit the text below it, then send the whole body with `doc_update`. Only what you changed
is changed: boxes keep their place, and everything in the `%% also` line stays. Keep the ids (the part before the bracket):
a new id is a new box. Swapping `LR` and `TD` lays all the boxes out again. If the person changed the drawing since you read
it, the update is refused: `get` the doc again.

## Writing

- Lead each section with its point. The first sentence should be enough for someone in a hurry.
- Be specific: names, numbers, dates, file paths. "Faster" is nothing; "opens in under 1 s" is something.
- Most of a doc is paragraphs. Use a block only when the content has that shape: a sequence is steps, variants are
  tabs, a comparison is a table.
- Short sentences, everyday words. No filler, no emoji, no restating the heading.
- Don't invent facts. What you don't know goes under open questions.

## Changing a doc

`get` first, then `doc_update` with the whole new `body`. Keep what you weren't asked to change.

## ER diagrams

A data model is drawn right in a Markdown doc, as an `erd` block. DevFlow draws it and places the tables. Use it for tables and
their relations, not a Mermaid `erDiagram`. The text is Eraser's ER syntax:

```erd
users [color: blue] {
  id uuid pk
  email string unique
  nickname string null
}
posts {
  id uuid pk
  author_id uuid fk
}
posts.author_id > users.id
```

- A column is a name, a type, then `pk`, `fk`, `unique` or `null`. Without `null` it always has a value.
- Relations: `>` many to one, `<` one to many, `-` one to one, `<>` many to many (no join table needed).
- Names with blanks or signs go in quotes: `"order items"`. Colours: red, orange, green, blue, purple.

`get` on the doc gives each diagram as its text with a `rev`; leave `rev` in when you send the doc back. A large one comes as
an outline of names: send that block back as it is, and it stays whole. For a change, use `erd_edit({ id: <doc>, ... })`, which
takes only the difference; its answer says what couldn't be read, so don't read it back. `erd_read` gives single tables, or SQL
with `sql: "postgres"`. A doc with several diagrams needs `diagram: 2`. `erd_import` draws a database the person has connected,
without its structure passing through you. For tasks from tables, `task_create` them with a link to the doc: `[Title](#/open/doc/<id>)`.
