import { parseDiagram, writeDiagram, type DEdge, type Diagram, type DNode, type Shape, type Tone } from '../docs/diagram'

/**
 * A drawing (an SVG with its Excalidraw scene inside) as diagram text, so agents can read it and say what to change.
 * Pure: it runs in the service worker too. Putting a change into a drawing needs a page: see draw.ts.
 */

/** An Excalidraw element, as far as this needs it. */
export interface El {
  id: string; type: string; x: number; y: number; width: number; height: number
  boundElements?: { id: string; type: string }[] | null
  containerId?: string | null; text?: string; originalText?: string; fontSize?: number; fontFamily?: number
  points?: [number, number][]; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null
  startArrowhead?: string | null; endArrowhead?: string | null
  strokeStyle?: string; strokeWidth?: number; strokeColor?: string; backgroundColor?: string; fillStyle?: string
  roundness?: unknown; customData?: Record<string, unknown>; isDeleted?: boolean; version?: number; versionNonce?: number
  [k: string]: unknown
}

export const isDrawing = (file: { name: string; mime: string } | null | undefined) => !!file && file.mime === 'image/svg+xml' && /\.excalidraw\.svg$/i.test(file.name)
export const drawingName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'Doc'} drawing.excalidraw.svg`

const bytesOf = (binary: string) => Uint8Array.from(binary, c => c.charCodeAt(0))
/** The shapes inside a kept drawing (base64 of its SVG), or null when there are none to read. */
export async function elementsIn(data: string): Promise<El[] | null> {
  try {
    const payload = /<!-- payload-start -->\s*([\s\S]+?)\s*<!-- payload-end -->/.exec(new TextDecoder().decode(bytesOf(atob(data))))?.[1]
    if (!payload) return null
    const packed = JSON.parse(atob(payload)) as { compressed: boolean; encoded: string }
    let bytes: Uint8Array = bytesOf(packed.encoded)
    if (packed.compressed) bytes = new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
    const { elements } = JSON.parse(new TextDecoder().decode(bytes)) as { elements: El[] }
    return Array.isArray(elements) ? elements.filter(e => !e.isDeleted) : null
  } catch { return null }
}

export const isBox = (e: El) => e.type === 'rectangle' || e.type === 'ellipse' || e.type === 'diamond'
const isLine = (e: El) => e.type === 'arrow' || e.type === 'line'

/** Which of the four colours a fill is nearest to; none for white, grey, see-through and violet. */
function toneOf(fill = ''): Tone | null {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(fill)
  if (!m) return null
  const [r, g, b] = m.slice(1).map(h => parseInt(h, 16) / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  if (d < 0.06) return null
  const hue = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  return hue < 20 || hue >= 330 ? 'red' : hue < 75 ? 'amber' : hue < 170 ? 'green' : hue < 250 ? 'blue' : null
}
const shapeOf = (e: El): Shape => (e.type === 'diamond' ? 'choice' : e.type === 'ellipse' ? 'round' : e.customData?.shape === 'store' ? 'store' : 'box')

/** A box's or an arrow's words: bound to it, or for a box, a text that lies in it. */
export function labelIn(e: El, all: El[]): El | undefined {
  const bound = all.find(t => t.type === 'text' && t.containerId === e.id)
  if (bound || !isBox(e)) return bound
  const inside = all.filter(t => {
    const x = t.x + t.width / 2, y = t.y + t.height / 2
    return t.type === 'text' && !t.containerId && x > e.x && x < e.x + e.width && y > e.y && y < e.y + e.height
  })
  return inside.length === 1 ? inside[0] : undefined
}
const words = (t: El | undefined) => (t?.originalText ?? t?.text ?? '').replace(/\s+/g, ' ').trim()

export interface Reading {
  text: string
  /** Boxes by the name they have in the text. */
  boxes: Map<string, El>
  /** For each arrow of the text, in its order: its element, and whether it was drawn the other way round. */
  lines: { el: El; turned: boolean }[]
  diagram: Diagram
}

/** A drawing as text: its boxes and the arrows that join them, and a note of everything else in it. */
export function readDrawing(all: El[]): Reading {
  const lines = all.filter(isLine), joined = new Set(lines.flatMap(l => [l.startBinding?.elementId, l.endBinding?.elementId]))
  const boxes = new Map<string, El>(), nameOf = new Map<string, string>(), used = new Set<El>()
  const nodes: DNode[] = []
  for (const e of all) {
    if (!isBox(e)) continue
    const label = labelIn(e, all)
    if (!words(label) && !joined.has(e.id)) continue
    // A box made from text keeps the name it had there; one drawn by hand gets a short one from its id, always the same.
    const letters = e.id.replace(/[^A-Za-z0-9]/g, '')
    let name = /^n-([\w-]+)$/.exec(e.id)?.[1] ?? '', n = 4
    while (!name || boxes.has(name)) { name = n > letters.length ? `b${letters}${n}` : `b${letters.slice(0, n)}`; n++ }
    boxes.set(name, e); nameOf.set(e.id, name); used.add(e)
    if (label) used.add(label)
    nodes.push({ id: name, label: words(label) || name, shape: shapeOf(e), tone: toneOf(e.backgroundColor), layer: 0, row: 0 })
  }
  const edges: DEdge[] = [], read: Reading['lines'] = []
  let wide = 0, high = 0
  for (const el of lines) {
    const a = nameOf.get(el.startBinding?.elementId ?? ''), b = nameOf.get(el.endBinding?.elementId ?? '')
    if (!a || !b) continue
    const label = labelIn(el, all), turned = !el.endArrowhead && !!el.startArrowhead
    used.add(el)
    if (label) used.add(label)
    edges.push({ from: turned ? b : a, to: turned ? a : b, label: words(label), dashed: el.strokeStyle === 'dashed' || el.strokeStyle === 'dotted', arrow: !!(el.endArrowhead || el.startArrowhead), thick: false })
    const last = edges[edges.length - 1]
    last.thick = !last.dashed && last.arrow && (el.strokeWidth ?? 2) >= 4
    read.push({ el, turned })
    const A = boxes.get(a)!, B = boxes.get(b)!
    wide += Math.abs(A.x + A.width / 2 - B.x - B.width / 2); high += Math.abs(A.y + A.height / 2 - B.y - B.height / 2)
  }
  const rest = all.filter(e => !used.has(e)), also: string[] = []
  const count = (what: string, n: number) => { if (n) also.push(`${n} ${what}${n > 1 ? (what === 'sketch' ? 'es' : 's') : ''}`) }
  count('sketch', rest.filter(e => e.type === 'freedraw').length)
  count('picture', rest.filter(e => e.type === 'image').length)
  count('loose line', rest.filter(isLine).length)
  count('shape', rest.filter(isBox).length)
  const texts = rest.filter(e => e.type === 'text' && words(e)).slice(0, 12).map(t => `“${words(t).slice(0, 80)}”`)
  if (texts.length) also.push(`text ${texts.join(', ')}`)
  const diagram: Diagram = { dir: high > wide ? 'TD' : 'LR', nodes, edges, at: new Map(), extra: also.length ? [`%% also in the drawing, kept as it is: ${also.join('; ')}`] : [] }
  return { text: writeDiagram(diagram), boxes, lines: read, diagram }
}

/** Reads diagram text, however many boxes a drawing has. */
export const parseAny = (text: string) => parseDiagram(text, true, Infinity)

/** A mark of what a diagram says, to tell a text that was changed from one that wasn't. */
export function revOf(text: string): string {
  const d = parseAny(text), s = d ? writeDiagram({ ...d, at: new Map(), extra: [] }) : text.trim()
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

export interface Change {
  turned: string | null
  gone: string[]; fresh: DNode[]; boxes: { now: DNode; label: boolean; shape: boolean; tone: boolean }[]
  cut: number[]; joined: DEdge[]; lines: { index: number; now: DEdge; label: boolean }[]
}
/** What a new text asks of a drawing, next to the text the drawing has now. */
export function changeBetween(was: Diagram, now: Diagram): Change {
  const before = new Map(was.nodes.map(n => [n.id, n])), after = new Set(now.nodes.map(n => n.id))
  const boxes = now.nodes.flatMap(n => {
    const b = before.get(n.id)
    if (!b) return []
    const c = { now: n, label: b.label !== n.label, shape: b.shape !== n.shape, tone: b.tone !== n.tone }
    return c.label || c.shape || c.tone ? [c] : []
  })
  // The same two boxes can be joined more than once: those pair up in order.
  const open = now.edges.map(e => ({ e, taken: false })), cut: number[] = [], lines: Change['lines'] = []
  was.edges.forEach((e, index) => {
    const like = open.filter(o => !o.taken && o.e.from === e.from && o.e.to === e.to)
    const same = like.find(o => o.e.label === e.label) ?? like[0]
    if (!same) { cut.push(index); return }
    same.taken = true
    const n = same.e
    if (n.label !== e.label || n.dashed !== e.dashed || n.arrow !== e.arrow || n.thick !== e.thick) lines.push({ index, now: n, label: n.label !== e.label })
  })
  const across = (d: string) => /LR|RL/.test(d)
  return {
    turned: was.nodes.length && across(was.dir) !== across(now.dir) ? now.dir : null,
    gone: was.nodes.filter(n => !after.has(n.id)).map(n => n.id), fresh: now.nodes.filter(n => !before.has(n.id)), boxes,
    cut, joined: open.filter(o => !o.taken).map(o => o.e), lines,
  }
}
