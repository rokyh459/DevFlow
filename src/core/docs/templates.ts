import { DOC_TEMPLATE } from '../model/schemas'

export type Template = (typeof DOC_TEMPLATE)[number]

/**
 * What each kind of doc contains, in this order. More sections may be added; these may not be left out.
 * The same sections apply to HTML docs (<df-section title>) and Markdown docs (## headings).
 */
export const TEMPLATES: Record<Template, { label: string; use: string; sections: { title: string; hint: string }[] }> = {
  plan: {
    label: 'Plan', use: 'What a project will do, and in what order',
    sections: [
      { title: 'Goal', hint: 'The one outcome this is for, and how you will know it worked.' },
      { title: 'Scope', hint: 'What is in, and what is deliberately out.' },
      { title: 'Roadmap', hint: 'Phases and milestones. In HTML docs use the live roadmap block.' },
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

/** A new doc with its sections in place, ready to fill in. */
export function starter(template: Template, format: 'md' | 'html', title: string): string {
  const { sections, use } = TEMPLATES[template]
  if (format === 'md') return sections.map(s => `## ${s.title}\n\n_${s.hint}_\n`).join('\n')
  const body = sections.map(s =>
    `<df-section title="${esc(s.title)}">\n  ${template === 'plan' && s.title === 'Roadmap' ? '<df-roadmap></df-roadmap>' : `<p><em>${esc(s.hint)}</em></p>`}\n</df-section>`)
  return [
    `<df-hero title="${esc(title)}" status="Draft"></df-hero>`,
    `<df-summary>\n  <p><em>${sections.length ? 'The whole doc in two or three sentences.' : esc(use)}</em></p>\n</df-summary>`,
    ...(body.length ? body : ['<df-section title="Notes">\n  <p></p>\n</df-section>']),
  ].join('\n\n') + '\n'
}
