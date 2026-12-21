import { describe, expect, it } from 'vitest'
import { nudge, place, tasksIn, tasksOf, tick, type NoteTask, type Placed } from '../src/core/notes/tasks'
import { docToNote, noteToDoc } from '../src/features/docs/editor/convert'

const short = (l: NoteTask[]): unknown[] => l.map(t => [t.done ? `✓${t.title}` : t.title, ...(t.description ? [`“${t.description}”`] : []), ...(t.subtasks.length ? [short(t.subtasks)] : [])])
const of = (body: string, title = '') => short(tasksIn({ title, body }))

describe('the tasks in a note', () => {
  it('a heading with a list is a task with subtasks, whatever kind of list', () => {
    expect(of('# Launch\n\n- Write **the** [post](https://x.y)\n- Tell `people`\n\n## Shop\n\n1. Milk\n2. Bread\n\n### Later\n\n- [ ] One\n- [x] Two\n\n## Nothing here\n\nJust words.'))
      .toEqual([['Launch', [['Write the post'], ['Tell people']]], ['Shop', [['Milk'], ['Bread']]], ['Later', [['One'], ['✓Two']]]])
  })
  it('what is between them describes the task, and a list in an item is its subtasks, at any depth', () => {
    expect(of('# Launch\n\nBy *Friday*.\n\n- Write\n  - a draft\n    - the intro\n  - the rest\n- Send')).toEqual([['Launch', '“By *Friday*.”', [['Write', [['a draft', [['the intro']]], ['the rest']]], ['Send']]]])
  })
  it('a note without lists is one task itself', () => {
    expect(short(tasksOf({ title: 'Trip', body: 'Pack *light*.' }))).toEqual([['Trip', '“Pack *light*.”']])
    expect(short(tasksOf({ title: '', body: '## Call **Ann**\n\nAbout the room' }))).toEqual([['Call Ann', '“About the room”']])
    expect(short(tasksOf({ title: '', body: '- A' }))).toEqual([['A']])
    expect(tasksOf({ title: '', body: '' })).toEqual([])
  })
  it('without a heading: the title, a label, or each item by itself', () => {
    expect(of('- A\n- B', 'Trip')).toEqual([['Trip', [['A'], ['B']]]])
    expect(of('Groceries:\n- A\n- B\n\n**Work**\n\n- C')).toEqual([['Groceries', [['A'], ['B']]], ['Work', [['C']]]])
    expect(of('- A\n  - a1\n  - a2\n- B\n-\n')).toEqual([['A', [['a1'], ['a2']]], ['B']])
    expect(of('Only words.')).toEqual([])
    expect(of('```\n- not a list\n```')).toEqual([])
  })
})

it('a checkbox is ticked in the text, and nothing else changes', () => {
  const body = '# A\n\n- [ ] one\n  - [x] two\n\n```\n- [ ] code\n```\n1. [ ] three'
  expect(tick(body, 1, false, 3)).toBe(body.replace('[x] two', '[ ] two'))
  expect(tick(body, 2, true, 3)).toBe(body.replace('[ ] three', '[x] three'))
  expect(tick(body, 0, true, 4)).toBeNull()
})

describe('putting them in order', () => {
  const rows = (s: string): Placed[] => s.split(' ').map(k => ({ key: k.replace(/-/g, ''), depth: /^-*/.exec(k)![0].length }))
  const text = (r: Placed[]) => r.map(x => '-'.repeat(x.depth) + x.key).join(' ')
  const all = 'A -a -b B -c D'
  it('a task takes its subtasks along, and never lands inside another', () => {
    expect(text(place(rows(all), 'B', 0, 1))).toBe('B -c A -a -b D')
    expect(text(place(rows(all), 'B', 1, 1))).toBe('A -B --c -a -b D')
    expect(text(place(rows(all), 'A', 3, 0))).toBe('B -c D A -a -b')
    expect(text(nudge(rows(all), 'A', 'down'))).toBe('B -c A -a -b D')
    expect(text(nudge(rows(all), 'B', 'up'))).toBe('B -c A -a -b D')
  })
  it('a row becomes a task or a subtask where it can', () => {
    expect(text(nudge(rows(all), 'D', 'in'))).toBe('A -a -b B -c -D')
    expect(text(nudge(rows(all), 'A', 'in'))).toBe(all)
    expect(text(nudge(rows(all), 'a', 'out'))).toBe('A -b a B -c D')
    expect(text(nudge(rows(all), 'b', 'down'))).toBe('A -a B -b -c D')
    expect(text(nudge(rows('A -a'), 'a', 'up'))).toBe('a A')
    expect(text(place(rows(all), 'D', 1, 0))).toBe('A -D -a -b B -c')
  })
  it('subtasks go as deep as wanted, one level under the row above at most', () => {
    expect(text(nudge(rows(all), 'b', 'in'))).toBe('A -a --b B -c D')
    expect(text(nudge(rows('A -a --b ---c'), 'c', 'in'))).toBe('A -a --b ---c')
    expect(text(nudge(rows('A -a --b'), 'a', 'out'))).toBe('A a -b')
    expect(text(nudge(rows('A -a --b -c'), 'b', 'out'))).toBe('A -a -b -c')
    expect(text(nudge(rows(all), 'B', 'in'))).toBe('A -a -b -B --c D')
  })
})

it('a note goes through the editor and comes back the same', () => {
  for (const s of ['# One\n\n- a\n- b\n  - c\n\n1. x\n2. y\n\n- [ ] t\n- [x] u\n\n> said\n\n```ts\nconst a = 1\n```\n\n---\n\n| a | b |\n| --- | --- |\n| 1 | 2 |', 'line one\nline two\n\n**bold** and _thin_', '::roadmap', 'a <b>tag</b>', '![a_b](https://x.y/z_1.png)', 'a ![b](c.png) d', '> [!NOTE]\n> Hi', 'see https://a.b/c_d_e and foo_bar, a@b.co.'])
    expect(docToNote(noteToDoc(s))).toBe(s)
  // What a note can't show as itself isn't a block of another kind.
  expect(JSON.stringify(noteToDoc('> [!NOTE]\n> Hi\n\n::roadmap'))).not.toMatch(/callout|liveBlock/)
})

it('a note shows its pictures and files, and writes them back as Markdown', () => {
  const s = 'Before\n\n![The board](file:pic-1)\n\nSee [report.pdf](file:doc-2) for more'
  const doc = noteToDoc(s)
  expect(JSON.stringify(doc)).toMatch(/"type":"image".*"src":"file:pic-1"/)
  expect(JSON.stringify(doc)).toMatch(/"type":"fileChip","attrs":\{"src":"file:doc-2","name":"report.pdf"\}/)
  expect(docToNote(doc)).toBe(s)
})
