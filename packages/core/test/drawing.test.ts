import { describe, expect, it } from 'vitest'
import { parseDiagram } from '@devflow/core/docs/diagram'
import { changeBetween, readDrawing, revOf, type El } from '@devflow/core/drawing/scene'

const box = (id: string, x: number, label: string, more: Partial<El> = {}): El[] => [
  { id, type: 'rectangle', x, y: 0, width: 200, height: 72, ...more },
  { id: `${id}-t`, type: 'text', x: x + 60, y: 26, width: 80, height: 20, text: label, containerId: id },
]
const arrow = (id: string, a: string, b: string, more: Partial<El> = {}): El => ({ id, type: 'arrow', x: 0, y: 0, width: 1, height: 1, startBinding: { elementId: a }, endBinding: { elementId: b }, endArrowhead: 'arrow', ...more })

describe('drawings read as text', () => {
  const all = [...box('n-A', 0, 'Client'), ...box('x9-Kq_77', 300, 'Added by hand', { backgroundColor: '#b2f2bb' }), arrow('l', 'n-A', 'x9-Kq_77', { strokeStyle: 'dashed' }), { id: 's', type: 'freedraw', x: 0, y: 300, width: 10, height: 10 } as El]
  it('keeps names, gives hand-drawn boxes one, and notes what else is there', () => {
    const r = readDrawing(all)
    expect([...r.boxes.keys()]).toEqual(['A', 'bx9Kq'])
    expect(r.diagram.nodes.map(n => [n.label, n.tone])).toEqual([['Client', null], ['Added by hand', 'green']])
    expect(r.text).toContain('A[Client] -.-> bx9Kq[Added by hand]')
    expect(r.text).toContain('kept as it is: 1 sketch')
    expect(parseDiagram(r.text)).not.toBeNull()
  })
  it('turns an arrow that points back the right way round', () => {
    expect(readDrawing([...all.slice(0, 4), arrow('l', 'n-A', 'x9-Kq_77', { endArrowhead: null, startArrowhead: 'arrow' })]).diagram.edges[0]).toMatchObject({ from: 'bx9Kq', to: 'A' })
  })
  it('marks a text by what it says, not how it is written', () => {
    expect(revOf('flowchart LR\nA[One]-->B[Two]')).toBe(revOf('flowchart LR\n  A["One"] --> B[Two]\n  %% a note'))
    expect(revOf('flowchart LR\nA-->B')).not.toBe(revOf('flowchart LR\nB-->A'))
  })
})

describe('what a new text changes', () => {
  const d = (s: string) => parseDiagram(`flowchart LR\n${s}`)!
  it('finds only what is different', () => {
    const c = changeBetween(d('A[One] --> B[Two] --> C[Three]'), d('A[First] --> B[Two]\nB -->|then| D[Four]\nclass B red'))
    expect(c.gone).toEqual(['C'])
    expect(c.fresh.map(n => n.id)).toEqual(['D'])
    expect(c.boxes.map(b => [b.now.id, b.label, b.tone])).toEqual([['A', true, false], ['B', false, true]])
    expect(c.cut).toEqual([1])
    expect(c.joined.map(e => [e.from, e.to, e.label])).toEqual([['B', 'D', 'then']])
    expect(c.turned).toBeNull()
  })
  it('is nothing for the same text', () => {
    const c = changeBetween(d('A --> B\nA --> B'), d('A --> B\nA --> B'))
    expect([c.gone, c.fresh, c.boxes, c.cut, c.joined, c.lines].flat()).toEqual([])
  })
})
