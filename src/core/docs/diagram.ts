import { escapeHtml } from './format'

/**
 * Flowcharts, from a small subset of Mermaid's syntax, so the same text also draws on GitHub:
 *   flowchart LR            (or TD; "graph" works too)
 *   A[Browser] --> B(Worker) -->|saves| C[(Database)]
 *   class A,B blue          (or A:::blue) blue, green, amber or red
 *   %% layout A:12,40 B:260,12     where boxes were dragged to; left out, they are laid out by themselves
 * Shapes: [box], (rounded), {choice}, [(store)]. Arrows: -->, ---, -.->, -.-, ==>, with |label|.
 * parseDiagram reads it, sceneOf places it and writeDiagram writes it back. Agents write and read diagrams this way; in the
 * doc they are Excalidraw drawings (core/drawing). renderDiagram shows one that hasn't become a drawing yet.
 */
export type Shape = 'box' | 'round' | 'choice' | 'store'
export type Tone = 'blue' | 'green' | 'amber' | 'red'
export interface DNode { id: string; label: string; shape: Shape; tone: Tone | null; layer: number; row: number }
export interface DEdge { from: string; to: string; label: string; dashed: boolean; arrow: boolean; thick: boolean }
export interface Diagram {
  dir: string; nodes: DNode[]; edges: DEdge[]
  /** Where boxes were dragged to, by id. */
  at: Map<string, { x: number; y: number }>
  /** Comments and styling that aren't drawn here, kept when the diagram is written back. */
  extra: string[]
}
export interface Placed extends DNode { x: number; y: number; w: number; h: number }
export interface Scene { across: boolean; nodes: Placed[]; edges: DEdge[] }

/** The colours as Mermaid writes them, so GitHub shows them too. Here they come from the stylesheet. */
export const TONES: Record<Tone, string> = {
  blue: 'fill:#dbeafe,stroke:#2563eb,color:#0f172a', green: 'fill:#dcfce7,stroke:#16a34a,color:#0f172a',
  amber: 'fill:#fef3c7,stroke:#d97706,color:#0f172a', red: 'fill:#fee2e2,stroke:#dc2626,color:#0f172a',
}
const isTone = (s: string): s is Tone => Object.hasOwn(TONES, s)

const END = String.raw`(?=\s|$|-->|---|-\.-|==>|&)`
const SHAPES: [Shape, RegExp][] = [
  ['store', /^\[\(\s*(?:"([^"]*)"|([^\]]+?))\s*\)\]/], ['box', /^\[\s*(?:"([^"]*)"|([^\]]+))\s*\]/],
  ['round', /^\(\s*(?:"([^"]*)"|([^)]+))\s*\)/], ['choice', /^\{\s*(?:"([^"]*)"|([^}]+))\s*\}/],
]
const ID = /^\s*([\w-]+?)(?=[[({]|:::|\s|$|-->|---|-\.-|==>|&)/
const TONE = new RegExp(`^:::([\\w-]+)${END}`)
const ARROW = /^\s*(-->|---|-\.->|-\.-|==>)(?:\|\s*(?:"([^"]*)"|([^|]*))\|)?/
const clean = (s: string) => s.trim().replace(/^"(.*)"$/, '$1').replace(/<br\s*\/?>/gi, ' ')

/** Reads a diagram, or null for anything it can't draw. `empty`: one with no boxes yet is fine too. */
export function parseDiagram(source: string, empty = false, max = 60): Diagram | null {
  const all = source.split('\n').flatMap(l => (l.trim().startsWith('%%') ? [l] : l.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/))).map(l => l.trim()).filter(Boolean)
  const lines = all.filter(l => !l.startsWith('%%'))
  const head = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)$/i.exec(lines[0] ?? '')
  if (!head) return null
  const nodes = new Map<string, DNode>()
  const edges: DEdge[] = []
  const at: Diagram['at'] = new Map()
  const extra: string[] = []
  const tones: [string, Tone][] = []
  for (const l of all.filter(l => l.startsWith('%%'))) {
    const layout = /^%%\s*layout\s+(.*)$/.exec(l)
    if (!layout) { extra.push(l); continue }
    for (const m of layout[1].matchAll(/([\w-]+):(-?\d+),(-?\d+)/g)) at.set(m[1], { x: Number(m[2]), y: Number(m[3]) })
  }
  for (const line of lines.slice(1)) {
    const cls = /^class\s+([\w-]+(?:\s*,\s*[\w-]+)*)\s+([\w-]+)$/.exec(line)
    if (cls && isTone(cls[2])) { for (const id of cls[1].split(',')) tones.push([id.trim(), cls[2]]); continue }
    if (cls || /^(classDef|style|linkStyle)\s/.test(line)) {
      const own = /^classDef\s+(\w+)/.exec(line)?.[1]
      if (!own || !isTone(own)) extra.push(line)
      continue
    }
    let rest = line
    let from: string | null = null
    let link: Omit<DEdge, 'from' | 'to'> | null = null
    while (rest.trim()) {
      const m = ID.exec(rest)
      if (!m) return null
      const id = m[1]
      rest = rest.slice(m[0].length)
      let label: string | undefined, shape: Shape = 'box'
      if (/^[[({]/.test(rest)) {
        const hit = SHAPES.map(([s, re]) => [s, re.exec(rest)] as const).find(([, x]) => x)
        if (!hit) return null
        shape = hit[0]; label = hit[1]![1] ?? hit[1]![2]
        rest = rest.slice(hit[1]![0].length)
      }
      const tone = TONE.exec(rest)
      if (tone) { rest = rest.slice(tone[0].length); if (isTone(tone[1])) tones.push([id, tone[1]]) }
      const known = nodes.get(id)
      if (!known) nodes.set(id, { id, label: clean(label ?? id), shape, tone: null, layer: 0, row: 0 })
      else if (label) Object.assign(known, { label: clean(label), shape })
      if (from && link) edges.push({ from, to: id, ...link })
      from = id
      if (!rest.trim()) break
      const a = ARROW.exec(rest)
      if (!a) return null
      rest = rest.slice(a[0].length)
      if (!rest.trim()) return null
      link = { label: clean(a[2] ?? a[3] ?? ''), dashed: a[1].startsWith('-.'), arrow: a[1].endsWith('>'), thick: a[1] === '==>' }
    }
  }
  if ((!nodes.size && !empty) || nodes.size > max) return null
  for (const [id, tone] of tones) { const n = nodes.get(id); if (n) n.tone = tone }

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
  return { dir: head[1].toUpperCase(), nodes: [...nodes.values()], edges, at, extra }
}

const OPEN: Record<Shape, [string, string]> = { box: ['[', ']'], round: ['(', ')'], choice: ['{', '}'], store: ['[(', ')]'] }
/** A label as Mermaid takes it: in quotes when it has a character that means something there. */
const word = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim().replace(/"/g, '”')
  return /^[\p{L}\p{N} .,?!'’”/+_-]*$/u.test(t) && !/--|-\./.test(t) ? t : `"${t}"`
}

/** A diagram as text again: the arrows with each box written out where it first appears, then colours and places. */
export function writeDiagram(d: Pick<Diagram, 'dir' | 'nodes' | 'edges' | 'at' | 'extra'>): string {
  const seen = new Set<string>()
  const byId = new Map(d.nodes.map(n => [n.id, n]))
  const box = (id: string) => {
    if (seen.has(id)) return id
    seen.add(id)
    const n = byId.get(id)!, [a, b] = OPEN[n.shape]
    return `${id}${a}${word(n.label || n.id)}${b}`
  }
  const out = [`flowchart ${d.dir}`]
  for (const e of d.edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue
    const line = e.dashed ? (e.arrow ? '-.->' : '-.-') : e.thick ? '==>' : e.arrow ? '-->' : '---'
    out.push(`  ${box(e.from)} ${line}${e.label ? `|${word(e.label.replace(/\|/g, '/'))}|` : ''} ${box(e.to)}`)
  }
  for (const n of d.nodes) if (!seen.has(n.id)) out.push(`  ${box(n.id)}`)
  for (const tone of Object.keys(TONES) as Tone[]) {
    const ids = d.nodes.filter(n => n.tone === tone).map(n => n.id)
    if (ids.length) out.push(`  classDef ${tone} ${TONES[tone]}`, `  class ${ids.join(',')} ${tone}`)
  }
  out.push(...d.extra.map(l => `  ${l}`))
  const places = d.nodes.filter(n => d.at.has(n.id)).map(n => { const p = d.at.get(n.id)!; return `${n.id}:${Math.round(p.x)},${Math.round(p.y)}` })
  if (places.length) out.push(`  %% layout ${places.join(' ')}`)
  return out.join('\n')
}

export const wrapText = (label: string, max = 20) => {
  const lines: string[] = ['']
  for (const word of label.split(/\s+/)) {
    const last = lines[lines.length - 1]
    if (last && `${last} ${word}`.length > max) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  if (lines.length > 3) return [...lines.slice(0, 2), `${lines[2]}…`]
  return lines
}
/** How many letters fit on a line of a box; a choice narrows to its points. */
export const lineLength = (shape: Shape) => (shape === 'choice' ? 13 : 20)

const W = 168, H = 60, CHOICE = 92, SIDE = 24
export const sizeOf = (shape: Shape) => ({ w: W, h: shape === 'choice' ? CHOICE : H })

/** Where everything goes: where it was dragged to, else in layers by what leads to what. */
export function sceneOf(d: Diagram): Scene {
  const layers = Math.max(0, ...d.nodes.map(n => n.layer)) + 1
  let across = /LR|RL/.test(d.dir)
  // Longer chains run down the page: across, they'd shrink to fit its width and couldn't be read.
  if (across && !d.at.size && layers > 4) across = false
  const gap = across ? 72 : 56
  const inLayer = Array.from({ length: layers }, (_, i) => d.nodes.filter(n => n.layer === i))
  const tall = (list: DNode[]) => Math.max(H, ...list.map(n => sizeOf(n.shape).h))
  const cell = tall(d.nodes)
  const breadth = (count: number) => count * (across ? cell : W) + (count - 1) * SIDE
  const most = breadth(Math.max(1, ...inLayer.map(l => l.length)))
  const auto = new Map<string, { x: number; y: number }>()
  let along = 0
  for (const list of inLayer) {
    const thick = across ? W : tall(list)
    const start = (most - breadth(list.length)) / 2
    for (const n of list) {
      const { h } = sizeOf(n.shape), side = start + n.row * ((across ? cell : W) + SIDE)
      auto.set(n.id, across ? { x: along, y: side + (cell - h) / 2 } : { x: side, y: along + (thick - h) / 2 })
    }
    along += thick + gap
  }
  // A box with no place of its own, among ones that have (written in later, as text), goes under them.
  const below = d.at.size ? Math.max(...d.nodes.filter(n => d.at.has(n.id)).map(n => d.at.get(n.id)!.y + sizeOf(n.shape).h), 0) + gap : 0
  let next = d.at.size ? Math.min(...[...d.at.values()].map(p => p.x)) : 0
  return {
    across, edges: d.edges,
    nodes: d.nodes.map(n => {
      let p = d.at.get(n.id)
      if (!p && d.at.size) { p = { x: next, y: below }; next += W + SIDE }
      return { ...n, ...sizeOf(n.shape), ...(p ?? auto.get(n.id)!) }
    }),
  }
}

/** The same, straight from the text. */
export const layoutDiagram = (source: string): Scene | null => { const d = parseDiagram(source); return d && sceneOf(d) }

type Rect = { x: number; y: number; w: number; h: number }
const f = (n: number) => String(Math.round(n * 10) / 10)

/** An arrow from one box to another: along the diagram's direction when it can, else between the sides that face. */
export function routeEdge(a: Rect, b: Rect, across: boolean): { path: string; x: number; y: number; beside: boolean; back: boolean } {
  const cx = (r: Rect) => r.x + r.w / 2, cy = (r: Rect) => r.y + r.h / 2
  const right = b.x - (a.x + a.w), left = a.x - (b.x + b.w), down = b.y - (a.y + a.h), up = a.y - (b.y + b.h)
  const flat = (x1: number, x2: number) => { const m = (x1 + x2) / 2; return { path: `M${f(x1)} ${f(cy(a))}C${f(m)} ${f(cy(a))} ${f(m)} ${f(cy(b))} ${f(x2)} ${f(cy(b))}`, x: m, y: (cy(a) + cy(b)) / 2, beside: false, back: false } }
  const tall = (y1: number, y2: number) => { const m = (y1 + y2) / 2; return { path: `M${f(cx(a))} ${f(y1)}C${f(cx(a))} ${f(m)} ${f(cx(b))} ${f(m)} ${f(cx(b))} ${f(y2)}`, x: (cx(a) + cx(b)) / 2, y: m, beside: false, back: false } }
  if (across) {
    if (right > 8) return flat(a.x + a.w, b.x)
    if (left < 8 || Math.abs(cx(a) - cx(b)) < W * 0.75) { if (down > 8) return tall(a.y + a.h, b.y); if (up > 8) return tall(a.y, b.y + b.h) }
  } else {
    if (down > 8) return tall(a.y + a.h, b.y)
    if (Math.abs(cy(a) - cy(b)) < H * 1.2) { if (right > 8) return flat(a.x + a.w, b.x); if (left > 8) return flat(a.x, b.x + b.w) }
  }
  // Going back: out of one side and into the same side of the other, so it stays clear of the forward arrows.
  const bend = 22
  if (across) {
    const y1 = a.y + a.h, y2 = b.y + b.h, y = Math.max(y1, y2) + bend
    return { path: `M${f(cx(a))} ${f(y1)}C${f(cx(a))} ${f(y)} ${f(cx(b))} ${f(y)} ${f(cx(b))} ${f(y2)}`, x: (cx(a) + cx(b)) / 2, y, beside: false, back: true }
  }
  const x1 = a.x + a.w, x2 = b.x + b.w, x = Math.max(x1, x2) + bend
  return { path: `M${f(x1)} ${f(cy(a))}C${f(x)} ${f(cy(a))} ${f(x)} ${f(cy(b))} ${f(x2)} ${f(cy(b))}`, x, y: (cy(a) + cy(b)) / 2, beside: true, back: true }
}

/** A box's outline, as SVG, at 0,0. */
export function shapeSvg(n: Pick<DNode, 'shape' | 'tone'>): string {
  const { w, h } = sizeOf(n.shape), cls = `d-node ${n.shape}${n.tone ? ` tone-${n.tone}` : ''}`
  if (n.shape === 'store') return `<path class="${cls}" d="M0 8a${w / 2} 8 0 0 1 ${w} 0v${h - 16}a${w / 2} 8 0 0 1 ${-w} 0zM0 8a${w / 2} 8 0 0 0 ${w} 0"/>`
  if (n.shape === 'choice') return `<path class="${cls}" d="M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}z"/>`
  return `<rect class="${cls}" width="${w}" height="${h}" rx="${n.shape === 'round' ? h / 2 : 10}"/>`
}

/** The smallest rectangle everything fits in, arrows that go back and their labels included. */
export function boundsOf(s: Scene): Rect {
  if (!s.nodes.length) return { x: 0, y: 0, w: 0, h: 0 }
  const by = new Map(s.nodes.map(n => [n.id, n]))
  let x1 = Math.min(...s.nodes.map(n => n.x)), y1 = Math.min(...s.nodes.map(n => n.y))
  let x2 = Math.max(...s.nodes.map(n => n.x + n.w)), y2 = Math.max(...s.nodes.map(n => n.y + n.h))
  for (const e of s.edges) {
    const r = routeEdge(by.get(e.from)!, by.get(e.to)!, s.across), half = e.label.length * 3.5
    if (r.beside) x2 = Math.max(x2, r.x + 8 + half * 2)
    else { x1 = Math.min(x1, r.x - half); x2 = Math.max(x2, r.x + half); y1 = Math.min(y1, r.y - 20); y2 = Math.max(y2, r.y + 2) }
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

export const ARROW_HEAD = (id: string) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0l8 4-8 4z"/></marker>`

export function renderDiagram(source: string): string | null {
  const s = layoutDiagram(source)
  if (!s) return null
  const PAD = 12, b = boundsOf(s), by = new Map(s.nodes.map(n => [n.id, n]))
  const edges = s.edges.map(e => {
    const r = routeEdge(by.get(e.from)!, by.get(e.to)!, s.across)
    // Beside an arrow that goes back up the page, the label starts right of the line, clear of the boxes.
    const label = e.label && `<text class="d-label${r.beside ? ' beside' : ''}" x="${f(r.beside ? r.x + 6 : r.x)}" y="${f(r.beside ? r.y + 4 : r.y - 6)}">${escapeHtml(e.label)}</text>`
    return `<path class="d-edge${e.dashed ? ' dashed' : ''}${e.thick ? ' thick' : ''}" d="${r.path}"${e.arrow ? ' marker-end="url(#d-arrow)"' : ''}/>${label}`
  }).join('')
  const nodes = s.nodes.map(n => {
    const lines = wrapText(n.label, lineLength(n.shape))
    const text = lines.map((l, i) => `<tspan x="${f(n.w / 2)}" y="${f(n.h / 2 + 4.5 + (i - (lines.length - 1) / 2) * 15)}">${escapeHtml(l)}</tspan>`).join('')
    return `<g transform="translate(${f(n.x)} ${f(n.y)})">${shapeSvg(n)}<text>${text}</text></g>`
  }).join('')
  const w = b.w + PAD * 2, h = b.h + PAD * 2
  return `<svg${w > 544 ? ' class="wide"' : ''} viewBox="${f(b.x - PAD)} ${f(b.y - PAD)} ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}" role="img" aria-label="${escapeHtml(s.nodes.map(n => n.label).join(', '))}"><defs>${ARROW_HEAD('d-arrow')}</defs>${edges}${nodes}</svg>`
}
