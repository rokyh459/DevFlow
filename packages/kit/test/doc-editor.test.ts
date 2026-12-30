import { describe, expect, it } from 'vitest'
import { docToMarkdown, markdownToDoc, serializeInline } from '@devflow/kit/editor/convert'
import { EXAMPLES } from '@devflow/core/docs/examples'
import { docProblems } from '@devflow/core/docs/validate'
import { sectionHint, starter, type Template } from '@devflow/core/docs/templates'
import { embedOf, widthOf } from '@devflow/core/docs/embed'
import { layoutDiagram, parseDiagram, writeDiagram } from '@devflow/core/docs/diagram'

const round = (md: string) => docToMarkdown(markdownToDoc(md))

describe('the doc editor’s Markdown', () => {
  it('writes every example doc so it reads back the same, and stays a doc of its kind', () => {
    for (const [t, e] of Object.entries(EXAMPLES)) {
      const once = round(e.body)
      expect(round(once), t).toBe(once)
      expect(docProblems({ format: 'md', template: t as Template, body: once }), t).toEqual([])
    }
  })
  it('keeps DevFlow’s blocks: callouts, steps, tabs, toggles, cards, diagrams and the live blocks', () => {
    const md = [
      '> [!WARNING]\n> Careful **now**', ':::steps\n### First\n\nDo it\n:::', '::::tabs\n:::tab{title="One"}\nHello\n:::\n\n:::tab{title="Two"}\nWorld\n:::\n::::',
      ':::accordion{title="More"}\nHidden\n:::', '::::cards\n:::card{title="Docs" href="https://example.com"}\nRead them\n:::\n::::',
      '```mermaid title="Flow"\nflowchart LR\n  A --> B\n```', '::roadmap', '::tasks{show="all" milestone="m1"}', '![The chart](file:abc)',
    ].join('\n\n')
    expect(round(md)).toBe(`${md}\n`)
  })
  it('gives a container inside a container more colons, so each closes where it should', () => {
    const md = '::::steps\n### One\n\n:::accordion{title="x"}\nIn\n:::\n::::'
    expect(round(md)).toBe(`${md}\n`)
  })
  it('keeps lists, to-dos, tables, quotes and code as they were', () => {
    const md = '- one\n- two\n  - nested\n\n1. first\n2. second\n\n- [ ] todo\n- [x] done\n\n| a | b |\n| --- | --- |\n| 1 | 2 \\| 3 |\n\n> quoted\n\n```ts title="a.ts"\nconst a = 1\n```'
    expect(round(md)).toBe(`${md}\n`)
  })
  it('writes marks around words, never against a space, and escapes what would turn into Markdown', () => {
    const text = (t: string, ...marks: string[]) => ({ type: 'text', text: t, marks: marks.map(type => ({ type })) })
    expect(serializeInline([text('bold ', 'bold'), text('both', 'bold', 'italic'), text(' plain')])).toBe('**bold _both_** plain')
    expect(serializeInline([text('a `tick`', 'code')])).toBe('`` a `tick` ``')
    expect(serializeInline([text('# not a heading, *not bold*, snake_case')])).toBe('\\# not a heading, \\*not bold\\*, snake_case')
    expect(serializeInline([{ type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://x.y' } }] }])).toBe('[site](https://x.y)')
  })
  it('starts a doc with its sections, and shows what goes in each until it is written', () => {
    expect(starter('decision')).toBe('## Context\n\n## Options\n\n| Option | Cost | For it | Against it |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |\n\n## Decision\n\n> [!TIP]\n>\n\n## Consequences\n\n- \n')
    // Opened in the editor, a new doc reads back as it was written, so opening it saves nothing.
    for (const t of ['plan', 'spec', 'architecture', 'decision', 'research', 'report'] as Template[]) {
      expect(round(starter(t)), t).toBe(starter(t))
      expect(docProblems({ format: 'md', template: t, body: starter(t) }), t).toEqual([])
    }
    expect(round('- [ ] ')).toBe('- [ ] \n')
    expect(round('1. ')).toBe('1. \n')
    // A section with nothing written yet opens with an empty line to write in; one with text, or a callout first, doesn't.
    const types = (md: string) => markdownToDoc(md).content!.map(n => n.type)
    expect(types('## A\n\n## B\n')).toEqual(['heading', 'paragraph', 'heading', 'paragraph'])
    expect(types('## A\n\n| In | Out |\n| --- | --- |\n|  |  |\n')).toEqual(['heading', 'paragraph', 'table'])
    expect(types('## A\n\n| In | Out |\n| --- | --- |\n| x |  |\n')).toEqual(['heading', 'table'])
    expect(types('## A\n\n> [!TIP]\n>\n')).toEqual(['heading', 'callout'])
    expect(types('## A\n\n::roadmap\n')).toEqual(['heading', 'liveBlock'])
    expect(sectionHint('decision', 'options')).toMatch(/alternatives/)
    expect(sectionHint('blank', 'Anything')).toBeNull()
    expect(markdownToDoc('').content).toEqual([{ type: 'paragraph' }])
  })
})

describe('pictures, videos and embeds', () => {
  it('reads a link to a file as its chip, and writes it back as the link', () => {
    for (const md of ['See [data \\[v2\\].csv](file:abc-1) here.\n', '[a.pdf](file:x) and [b.zip](file:y)\n']) expect(round(md)).toBe(md)
    expect(JSON.stringify(markdownToDoc('[a.pdf](file:x)'))).toContain('"fileChip"')
  })

  it('keeps their width and height', () => {
    for (const md of [
      '::embed{src="https://www.youtube.com/watch?v=dQw4w9WgXcQ" width="60" height="400"}',
      '::embed{src="https://www.figma.com/file/abc/Design"}',
      '::video{src="file:abc123" width="80"}',
      '::image{src="file:abc123" alt="The queue" width="45"}',
      '![The queue](file:abc123)',
    ]) expect(round(md)).toBe(`${md}\n`)
  })
  it('writes a picture at full width as GitHub does, and leaves out one not chosen yet', () => {
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'image', attrs: { src: 'file:a', alt: 'x', width: null } }] })).toBe('![x](file:a)\n')
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'image', attrs: { src: 'file:a', alt: 'x', width: 100 } }] })).toBe('![x](file:a)\n')
    expect(docToMarkdown({ type: 'doc', content: [{ type: 'embed', attrs: { src: '' } }, { type: 'paragraph', content: [{ type: 'text', text: 'after' }] }] })).toBe('after\n')
  })
  it('turns links into players', () => {
    expect(embedOf('https://youtu.be/dQw4w9WgXcQ?t=42')).toMatchObject({ provider: 'YouTube', src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42' })
    expect(embedOf('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(embedOf('https://vimeo.com/76979871')?.src).toBe('https://player.vimeo.com/video/76979871')
    expect(embedOf('https://www.loom.com/share/0281766fa2d04bb788eaf19e65135184')?.src).toBe('https://www.loom.com/embed/0281766fa2d04bb788eaf19e65135184')
    expect(embedOf('https://docs.google.com/spreadsheets/d/1AbC/edit#gid=0')).toMatchObject({ provider: 'Google Sheets', src: 'https://docs.google.com/spreadsheets/d/1AbC/preview' })
    expect(embedOf('https://codepen.io/team/pen/xyz')?.src).toBe('https://codepen.io/team/embed/xyz?default-tab=result')
    expect(embedOf('https://example.com/page')).toMatchObject({ provider: 'example.com', src: 'https://example.com/page' })
    expect(embedOf('http://example.com')).toBeNull()
    expect(embedOf('javascript:alert(1)')).toBeNull()
  })
  it('keeps widths between 20 and 99', () => {
    expect([widthOf(10), widthOf(20), widthOf('55'), widthOf(100), widthOf('x')]).toEqual([null, 20, 55, null, null])
  })
})

describe('text diagrams opened as drawings', () => {
  it('gives every box a place, one step after what leads to it', () => {
    const d = layoutDiagram('flowchart TD\n  A[Sender] --> B(Server) -->|stores| C[(Data)]\n  C -.->|retry| A')!
    expect(d.nodes.map(n => [n.id, n.shape])).toEqual([['A', 'box'], ['B', 'round'], ['C', 'store']])
    const y = Object.fromEntries(d.nodes.map(n => [n.id, n.y]))
    expect(y.A < y.B && y.B < y.C).toBe(true)
    expect(d.edges.map(e => [e.from, e.to, e.label, e.dashed])).toEqual([['A', 'B', '', false], ['B', 'C', 'stores', false], ['C', 'A', 'retry', true]])
    expect(layoutDiagram('not a diagram')).toBeNull()
  })
  it('writes a diagram back as the same text, places and colours included', () => {
    const d = parseDiagram('flowchart LR\n  A["a; b (c)"]:::red -.->|x y| B{ok?}\n  B ==> A\n  %% layout A:1,2 B:-30,44')!
    const text = writeDiagram(d), again = parseDiagram(text)!
    expect(writeDiagram(again)).toBe(text)
    expect(again.nodes.map(n => [n.label, n.shape, n.tone])).toEqual([['a; b (c)', 'box', 'red'], ['ok?', 'choice', null]])
    expect(again.at.get('B')).toEqual({ x: -30, y: 44 })
    expect(again.edges.map(e => [e.dashed, e.thick])).toEqual([[true, false], [false, true]])
  })
})

describe('tables', () => {
  it('keep how their columns are aligned', () => {
    const md = '| A | B | C | D |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 |'
    expect(docToMarkdown(markdownToDoc(md)).trim()).toBe(md)
  })
})
