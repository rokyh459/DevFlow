import { escapeHtml } from './format'

/**
 * Flowcharts as SVG, from a small subset of Mermaid's syntax, so the same text also draws on GitHub:
 *   flowchart LR            (or TD; "graph" works too)
 *   A[Browser] --> B(Worker) -->|saves| C[(Database)]
 * Shapes: [box], (rounded), {choice}, [(store)]. Arrows: -->, ---, -.->, ==>, with |label|.
 * Returns null for anything else; the text is shown instead.
 */
interface DNode { id: string; label: string; shape: 'box' | 'round' | 'choice' | 'store'; layer: number; row: number }
interface DEdge { from: string; to: string; label: string; dashed: boolean; arrow: boolean }

const NODE = /^\s*([\w-]+?)(?:\[\(([^\]]+?)\)\]|\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?(?=\s|$|-->|---|-\.->|==>|;|&)/
const ARROW = /^\s*(-->|---|-\.->|==>)(?:\|([^|]*)\|)?/
const clean = (s: string) => s.trim().replace(/^"(.*)"$/, '$1').replace(/<br\s*\/?>/gi, ' ')

export function parseDiagram(source: string): { across: boolean; nodes: DNode[]; edges: DEdge[] } | null {
  const lines = source.split(/\n|;/).map(l => l.trim()).filter(l => l && !l.startsWith('%%'))
  const head = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)$/i.exec(lines[0] ?? '')
  if (!head) return null
  const nodes = new Map<string, DNode>()
  const edges: DEdge[] = []
  for (const line of lines.slice(1)) {
    let rest = line
    let from: string | null = null
    let link: { label: string; dashed: boolean; arrow: boolean } | null = null
    while (rest.trim()) {
      const m = NODE.exec(rest)
      if (!m) return null
      rest = rest.slice(m[0].length)
      const label = m[2] ?? m[3] ?? m[4] ?? m[5]
      const shape = m[2] ? 'store' : m[4] ? 'round' : m[5] ? 'choice' : 'box'
      const known = nodes.get(m[1])
      if (!known) nodes.set(m[1], { id: m[1], label: clean(label ?? m[1]), shape, layer: 0, row: 0 })
      else if (label) Object.assign(known, { label: clean(label), shape })
      if (from && link) edges.push({ from, to: m[1], ...link })
      from = m[1]
      if (!rest.trim()) break
      const a = ARROW.exec(rest)
      if (!a) return null
      rest = rest.slice(a[0].length)
      if (!rest.trim()) return null
      link = { label: clean(a[2] ?? ''), dashed: a[1] === '-.->', arrow: a[1] !== '---' }
    }
  }
  if (!nodes.size || nodes.size > 60) return null

  // Each node one step after the furthest node that leads to it. Loops stop at the number of nodes.
  const back = new Set<DEdge>()
  edges.forEach((e, i) => {
    const earlier = edges.slice(0, i).filter(x => !back.has(x))
    const walk = (a: string, seen: Set<string>): boolean => a === e.from || earlier.some(x => x.from === a && !seen.has(x.to) && walk(x.to, seen.add(x.to)))
    if (walk(e.to, new Set([e.to]))) back.add(e)
  })
  for (let i = 0; i < nodes.size; i++) {
    for (const e of edges) if (!back.has(e)) nodes.get(e.to)!.layer = Math.max(nodes.get(e.to)!.layer, nodes.get(e.from)!.layer + 1)
  }
  const rows = new Map<number, number>()
  for (const n of nodes.values()) { n.row = rows.get(n.layer) ?? 0; rows.set(n.layer, n.row + 1) }
  return { across: /LR|RL/i.test(head[1]), nodes: [...nodes.values()], edges }
}

const wrapText = (label: string, max = 20) => {
  const lines: string[] = ['']
  for (const word of label.split(/\s+/)) {
    const last = lines[lines.length - 1]
    if (last && `${last} ${word}`.length > max) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  if (lines.length > 4) return [...lines.slice(0, 3), `${lines[3]}…`]
  return lines
}

export function renderDiagram(source: string): string | null {
  const d = parseDiagram(source)
  if (!d) return null
  // Longer chains run down the page: across, they'd shrink to fit its width and couldn't be read.
  if (d.across && Math.max(...d.nodes.map(n => n.layer)) > 3) d.across = false
  const W = 168, H = 60, GAP = d.across ? 72 : 56, SIDE = 24, PAD = 12
  const count = new Map<number, number>()
  for (const n of d.nodes) count.set(n.layer, (count.get(n.layer) ?? 0) + 1)
  const most = Math.max(...count.values())
  const across = (layers: number, size: number) => layers * size + (layers - 1) * GAP
  const layers = Math.max(...d.nodes.map(n => n.layer)) + 1
  const breadth = most * (d.across ? H : W) + (most - 1) * SIDE
  const width = PAD * 2 + (d.across ? across(layers, W) : breadth)
  const height = PAD * 2 + (d.across ? breadth : across(layers, H))
  const at = new Map(d.nodes.map(n => {
    const own = count.get(n.layer)!
    const offset = (breadth - (own * (d.across ? H : W) + (own - 1) * SIDE)) / 2
    const along = PAD + n.layer * ((d.across ? W : H) + GAP)
    const side = PAD + offset + n.row * ((d.across ? H : W) + SIDE)
    return [n.id, d.across ? { x: along, y: side } : { x: side, y: along }]
  }))
  const f = (n: number) => String(Math.round(n * 10) / 10)

  const edges = d.edges.map(e => {
    const a = at.get(e.from)!, b = at.get(e.to)!
    const forward = d.across ? b.x > a.x : b.y > a.y
    let path: string, mx: number, my: number
    if (forward) {
      const [x1, y1, x2, y2] = d.across ? [a.x + W, a.y + H / 2, b.x, b.y + H / 2] : [a.x + W / 2, a.y + H, b.x + W / 2, b.y]
      mx = (x1 + x2) / 2; my = (y1 + y2) / 2
      path = d.across ? `M${f(x1)} ${f(y1)}C${f(mx)} ${f(y1)} ${f(mx)} ${f(y2)} ${f(x2)} ${f(y2)}` : `M${f(x1)} ${f(y1)}C${f(x1)} ${f(my)} ${f(x2)} ${f(my)} ${f(x2)} ${f(y2)}`
    } else {
      // Going back: out of one side and into the same side of the other, so it stays clear of the forward arrows.
      const [x1, y1, x2, y2] = d.across ? [a.x + W / 2, a.y + H, b.x + W / 2, b.y + H] : [a.x + W, a.y + H / 2, b.x + W, b.y + H / 2]
      const bend = 22
      mx = d.across ? (x1 + x2) / 2 : Math.max(x1, x2) + bend; my = d.across ? Math.max(y1, y2) + bend : (y1 + y2) / 2
      path = d.across ? `M${f(x1)} ${f(y1)}C${f(x1)} ${f(my)} ${f(x2)} ${f(my)} ${f(x2)} ${f(y2)}` : `M${f(x1)} ${f(y1)}C${f(mx)} ${f(y1)} ${f(mx)} ${f(y2)} ${f(x2)} ${f(y2)}`
    }
    // Beside an arrow that goes back up the page, the label starts right of the line, clear of the boxes.
    const beside = !forward && !d.across
    const label = e.label && `<text class="d-label${beside ? ' beside' : ''}" x="${f(beside ? mx + 6 : mx)}" y="${f(beside ? my + 4 : my - 6)}">${escapeHtml(e.label)}</text>`
    return `<path class="d-edge${e.dashed ? ' dashed' : ''}" d="${path}"${e.arrow ? ' marker-end="url(#d-arrow)"' : ''}/>${label}`
  }).join('')

  const nodes = d.nodes.map(n => {
    const { x, y } = at.get(n.id)!
    const lines = wrapText(n.label)
    const text = lines.map((l, i) => `<tspan x="${f(x + W / 2)}" y="${f(y + H / 2 + 4.5 + (i - (lines.length - 1) / 2) * 15)}">${escapeHtml(l)}</tspan>`).join('')
    const shape = n.shape === 'store'
      ? `<path class="d-node store" d="M${x} ${y + 8}a${W / 2} 8 0 0 1 ${W} 0v${H - 16}a${W / 2} 8 0 0 1 ${-W} 0zM${x} ${y + 8}a${W / 2} 8 0 0 0 ${W} 0"/>`
      : `<rect class="d-node ${n.shape}" x="${x}" y="${y}" width="${W}" height="${H}" rx="${n.shape === 'round' ? H / 2 : 10}"/>`
    return `${shape}<text>${text}</text>`
  }).join('')
  const back = d.edges.filter(e => { const a = at.get(e.from)!, b = at.get(e.to)!; return d.across ? b.x <= a.x : b.y <= a.y })
  const extra = back.length ? 28 + (d.across ? 0 : Math.max(...back.map(e => (e.label?.length ?? 0) * 7))) : 0
  const w = width + (d.across ? 0 : extra), h = height + (d.across ? extra : 0)
  return `<svg${w > 544 ? ' class="wide"' : ''} viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}" role="img" aria-label="${escapeHtml(d.nodes.map(n => n.label).join(', '))}"><defs><marker id="d-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0l8 4-8 4z"/></marker></defs>${edges}${nodes}</svg>`
}
