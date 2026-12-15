# Writing DevFlow docs

Every DevFlow doc looks the same because DevFlow draws it: you write **content in fixed blocks**, never styling.
`doc_create` checks the format and tells you what to fix.

**Format.** Use `format: "html"` for anything people read and come back to. Use `"md"` for quick working notes.
Both use the same templates and the same required sections.

## Templates

Sections in this order. You may add more; you may not leave one out. Nothing to say? Say that in one line.

| `template` | Use it for | Required sections |
|---|---|---|
| `plan` | What a project will do, and in what order | Goal, Scope, Roadmap, Risks, Open questions |
| `spec` | How one feature should behave | Problem, Solution, Behaviour, Design, Acceptance |
| `architecture` | How a system fits together | Overview, Parts, Data flow, Constraints |
| `decision` | One choice, and why it was made | Context, Options, Decision, Consequences |
| `research` | What was found out, and how sure it is | Question, Findings, Sources, Recommendation |
| `report` | Where a project stands | Status, Done, Next, Problems |
| `blank` | Anything else | none |

## Structure of an HTML doc

1. `<df-hero>` first, once. 2. `<df-summary>`: the whole doc in two or three sentences, so a reader can stop there.
3. One `<df-section title="…">` per section. Everything else goes inside sections.

```html
<df-hero title="Offline mode" subtitle="Keep working without a connection" status="Draft" date="12 March 2026"></df-hero>

<df-summary>
  <p>The app keeps working offline and catches up when the connection returns. We store changes on the device first.</p>
</df-summary>

<df-section title="Goal">
  <p>Someone on a train can do everything except sign in.</p>
  <df-stats>
    <df-stat value="0" label="Lost changes" note="in a week of testing"></df-stat>
    <df-stat value="< 1 s" label="To open offline"></df-stat>
  </df-stats>
</df-section>
```

## Blocks

| Block | For | Attributes |
|---|---|---|
| `df-hero` | Title of the doc | `title`, `subtitle`, `status`, `date` |
| `df-summary` | The doc in short | |
| `df-section` | A section | `title` |
| `df-callout` | One thing that must not be missed | `kind`: info, tip, warning, danger, decision; `title` |
| `df-stats` > `df-stat` | 2 to 4 numbers that matter | `value`, `label`, `note` |
| `df-timeline` > `df-event` | Things in time | `title`, `date`, `state`: done, active, upcoming |
| `df-steps` > `df-step` | Things done in order | `title` |
| `df-compare` > `df-option` | Alternatives side by side | `title`, `verdict`: chosen, rejected, open |
| `df-checklist` > `df-item` | Things that are true or not yet | `done` |
| `df-diagram` | How parts connect | `title` |
| `df-code` | Code | `lang`, `title` |
| `df-figure` | An attached image | `file` (id of the attached doc), `caption` |
| `df-roadmap` | The project's live roadmap | |
| `df-tasks` | The project's live tasks | `milestone` (id), `show`: open, all |

Inside blocks you can use: `p h3 h4 ul ol li table thead tbody tr th td a strong em code kbd del sub sup blockquote br hr`.
`th` and `td` take `align`. Nothing else exists: no `div`, `span`, `class`, `style`, `script` or `img`.
In text, write `<` as `&lt;` and `&` as `&amp;`. Inside `df-code` and `df-diagram`, write them as they are.

**Live blocks.** `df-roadmap` and `df-tasks` always show the current state. Use them instead of copying milestones or
tasks into a doc, where they go stale.

**Diagrams** are flowcharts in this form, up to 60 boxes:

```
flowchart LR
  A[Browser] --> B(Worker) -->|saves| C[(Database)]
  B -.-> D{Online?}
```

`LR` runs across (up to four steps; longer ones are drawn down the page), `TD` runs down. `[box]` `(rounded)` `{choice}` `[(store)]`; `-->` `---` `-.->`. Labels of one to four
words. For anything else, use a table or steps.

## Writing

- Lead each section with its point. The first sentence should be enough for someone in a hurry.
- Be specific: names, numbers, dates, file paths. "Faster" is nothing; "opens in under 1 s" is something.
- Pick the block that fits the content: a comparison is `df-compare`, a sequence is `df-steps`, plain reasoning is
  paragraphs. Most of a doc is paragraphs. At most one callout per section.
- Short sentences, everyday words. No filler, no emoji, no restating the heading.
- Don't invent facts. What you don't know goes under open questions.

## Changing a doc

`doc_get` first, then `doc_update` with the whole new `body`. Keep what you weren't asked to change.
