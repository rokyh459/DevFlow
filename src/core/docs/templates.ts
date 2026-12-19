import { DOC_TEMPLATE } from '../model/schemas'

export type Template = (typeof DOC_TEMPLATE)[number]

/**
 * What each kind of doc contains, in this order. More sections may be added; these may not be left out.
 * Each is a `## heading` in the doc's Markdown.
 */
export const TEMPLATES: Record<Template, { label: string; use: string; sections: { title: string; hint: string }[] }> = {
  plan: {
    label: 'Plan', use: 'What a project will do, and in what order',
    sections: [
      { title: 'Goal', hint: 'The one outcome this is for, and how you will know it worked.' },
      { title: 'Scope', hint: 'What is in, and what is deliberately out.' },
      { title: 'Roadmap', hint: 'Phases and milestones. ::roadmap shows the live roadmap here.' },
      { title: 'Risks', hint: 'What could go wrong, and what you will do about it.' },
      { title: 'Open questions', hint: 'What is still undecided, and who or what decides it.' },
    ],
  },
  spec: {
    label: 'Spec', use: 'How one feature should behave',
    sections: [
      { title: 'Problem', hint: 'Who has it, and what happens today.' },
      { title: 'Solution', hint: 'What people will be able to do, from their side.' },
      { title: 'Behaviour', hint: 'Every case, including empty, error and edge cases.' },
      { title: 'Design', hint: 'Data, interfaces, and the parts of the code that change.' },
      { title: 'Acceptance', hint: 'A checklist that decides whether it is done.' },
    ],
  },
  architecture: {
    label: 'Architecture', use: 'How a system fits together',
    sections: [
      { title: 'Overview', hint: 'The system in a paragraph and a diagram.' },
      { title: 'Parts', hint: 'Each part, what it owns, and where it lives.' },
      { title: 'Data flow', hint: 'What happens, step by step, for the main case.' },
      { title: 'Constraints', hint: 'The rules a change must not break, and why.' },
    ],
  },
  decision: {
    label: 'Decision', use: 'One choice, and why it was made',
    sections: [
      { title: 'Context', hint: 'What forced a choice.' },
      { title: 'Options', hint: 'The real alternatives, with what each costs.' },
      { title: 'Decision', hint: 'What was chosen, and the reason that settled it.' },
      { title: 'Consequences', hint: 'What gets easier, what gets harder, when to revisit.' },
    ],
  },
  research: {
    label: 'Research', use: 'What was found out, and how sure it is',
    sections: [
      { title: 'Question', hint: 'What you wanted to know, and what it is for.' },
      { title: 'Findings', hint: 'What you found, most useful first.' },
      { title: 'Sources', hint: 'Where each finding comes from, as links.' },
      { title: 'Recommendation', hint: 'What to do with this.' },
    ],
  },
  report: {
    label: 'Report', use: 'Where a project stands',
    sections: [
      { title: 'Status', hint: 'On track or not, in one line, with the numbers.' },
      { title: 'Done', hint: 'What was finished since the last report.' },
      { title: 'Next', hint: 'What comes next, and when.' },
      { title: 'Problems', hint: 'What is in the way. Say so if nothing is.' },
    ],
  },
  blank: { label: 'Blank', use: 'Anything else', sections: [] },
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

const table = (cols: string[], rows = 2) => [`| ${cols.join(' | ')} |`, `| ${cols.map(() => '---').join(' | ')} |`, ...Array.from({ length: rows }, () => `|${cols.map(() => '  ').join('|')}|`)].join('\n')
const todo = (n = 1) => Array.from({ length: n }, () => '- [ ] ').join('\n')
const callout = (kind: string) => `> [!${kind}]\n>`

/**
 * The blocks each section starts with, in the shape its kind of doc is known by (the pictures you choose from show
 * them filled in). A section with none starts with a line to write in. Every empty place shows, greyed, what goes there.
 */
const START: Record<Template, Record<string, string>> = {
  plan: { Scope: table(['In', 'Out']), Roadmap: '::roadmap', Risks: table(['Risk', 'What we will do'], 1), 'Open questions': todo() },
  spec: { Behaviour: table(['When', 'Then'], 3), Acceptance: todo(2) },
  architecture: {
    Overview: '```mermaid\nflowchart LR\n  A[Client] --> B(Service) --> C[(Database)]\n```',
    Parts: table(['Part', 'What it owns', 'Where it lives']), 'Data flow': '1. ', Constraints: callout('WARNING'),
  },
  decision: { Options: table(['Option', 'Cost', 'For it', 'Against it']), Decision: callout('TIP'), Consequences: '- ' },
  research: { Findings: `1. \n\n${callout('NOTE')}`, Sources: '- ' },
  report: { Status: callout('TIP'), Done: todo(), Next: table(['What', 'When']) },
  blank: {},
}

/** A new doc with its sections in place and the blocks each starts with, ready to fill in. */
export function starter(template: Template): string {
  const { sections } = TEMPLATES[template]
  return sections.map(s => `## ${s.title}\n${START[template][s.title] ? `\n${START[template][s.title]}\n` : ''}`).join('\n')
}

/** What a section of a template is for, by its heading: the editor shows it in the section until it is written. */
export function sectionHint(template: Template, heading: string): string | null {
  const name = heading.trim().toLowerCase()
  return TEMPLATES[template].sections.find(s => s.title.toLowerCase() === name)?.hint ?? null
}

/** What an empty callout is for: its section's hint when it opens the section, else what the template put it there for. */
export function calloutHint(template: Template, heading: string, first: boolean): string | null {
  if (template === 'research' && heading.trim().toLowerCase() === 'findings' && !first) return 'How sure these are, and what each rests on.'
  return first ? sectionHint(template, heading) : null
}

export function pageStarter(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="devflow-kit">
  <title>${esc(title)}</title>
  <style>
    /* DevFlow's look comes from the kit above (remove that tag for a blank page). Your CSS here wins over it. */
  </style>
</head>
<body>
  <div class="reader-wrap"><div class="reader">
    <article class="reader-main">
      <header class="reader-header">
        <h1 class="reader-title">${esc(title)}</h1>
        <p class="reader-desc">One sentence: what this page is for.</p>
      </header>
      <div class="prose">
        <h2 id="first">First section</h2>
        <p>Any HTML, CSS and JavaScript works here, libraries from a CDN too. It runs in a sandbox, apart from DevFlow.</p>
      </div>
    </article>
  </div></div>
  <script>
    // Your script.
  </script>
</body>
</html>
`
}
