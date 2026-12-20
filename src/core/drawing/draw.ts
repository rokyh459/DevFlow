import { convertToExcalidrawElements, exportToSvg, FONT_FAMILY, loadFromBlob, MIME_TYPES, restoreElements } from '@excalidraw/excalidraw'
import { sceneOf, sizeOf, type DEdge, type Diagram, type DNode, type Tone } from '../docs/diagram'
import { changeBetween, isBox, labelIn, parseAny, readDrawing, type El } from './scene'

/**
 * Diagram text into an Excalidraw drawing: a new one laid out, or a change put into one that exists, where everything the
 * text doesn't speak of stays as it was drawn. It needs a page (text is measured, the SVG is built), so for agents it runs
 * in the offscreen document.
 */

// Excalidraw's fonts come with DevFlow, not from a CDN.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = `${location.origin}/excalidraw/`

type Scene = Parameters<typeof exportToSvg>[0]
type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>

/* ── Fonts ── */

const FOLDER: Record<string, string> = { 'Comic Shanns': 'ComicShanns', 'Lilita One': 'Lilita', 'Liberation Sans': 'Liberation' }
let fontIndex: Promise<Record<string, string[]>> | null = null
const fontFiles = async (family: string) => {
  fontIndex ??= fetch('/excalidraw/fonts/index.json').then(r => r.json())
  const folder = FOLDER[family] ?? family
  return ((await fontIndex)[folder] ?? []).map(f => `/excalidraw/fonts/${folder}/${f}`)
}
const base64 = (buf: ArrayBuffer) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }

/**
 * Puts the fonts a drawing uses inside it, whole, from DevFlow's own copies, so it shows the same anywhere as a
 * picture. (Excalidraw would cut them down to the letters used, but that needs code built from strings, which Chrome
 * never lets an extension run.)
 */
async function inlineFonts(svg: SVGSVGElement) {
  const families = new Set([...svg.querySelectorAll('text')].map(t => (t.getAttribute('font-family') ?? '').split(',')[0].trim().replace(/^["']|["']$/g, '')).filter(Boolean))
  const faces: string[] = []
  for (const family of families) for (const file of await fontFiles(family)) {
    faces.push(`@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${base64(await (await fetch(file)).arrayBuffer())}) format("woff2")}`)
  }
  if (!faces.length) return
  const ns = 'http://www.w3.org/2000/svg'
  const defs = svg.querySelector('defs') ?? svg.insertBefore(document.createElementNS(ns, 'defs'), svg.firstChild)
  const style = document.createElementNS(ns, 'style')
  style.textContent = faces.join('')
  defs.appendChild(style)
}

let measured: Promise<unknown> | null = null
/** The font new text is in, ready to be measured. */
const fontReady = () => (measured ??= fontFiles('Nunito').then(files => Promise.all(files.map(async f => { document.fonts.add(await new FontFace('Nunito', `url(${f})`).load()) }))).catch(() => { measured = null }))

/** A drawing as it is kept: an SVG with the drawing and its fonts inside. */
export async function svgOf(elements: Scene['elements'], appState: Scene['appState'], files: Scene['files']) {
  const svg = await exportToSvg({
    elements, files, appState: { ...appState, exportBackground: false, exportWithDarkMode: false, exportEmbedScene: true },
    exportPadding: 16, skipInliningFonts: true,
  })
  await inlineFonts(svg)
  return new XMLSerializer().serializeToString(svg)
}

/* ── Boxes ── */

const K = 1.3, BIG = 1.2
/** A box's size in a drawing. A choice is wider: only its middle holds words. */
const sizeIn = (shape: DNode['shape']) => { const { w, h } = sizeOf(shape); return { w: w * (shape === 'choice' ? 1.5 : BIG), h: h * BIG } }
const COLOUR: Record<Tone, [fill: string, stroke: string]> = { blue: ['#a5d8ff', '#1971c2'], green: ['#b2f2bb', '#2f9e44'], amber: ['#ffec99', '#f08c00'], red: ['#ffc9c9', '#e03131'] }
const INK = '#1e1e1e'
const make = (skeleton: Record<string, unknown>) => convertToExcalidrawElements([skeleton] as unknown as Skeleton, { regenerateIds: false }) as unknown as El[]
const typeOf = { box: 'rectangle', store: 'rectangle', choice: 'diamond', round: 'ellipse' } as const
const touch = (e: El) => { e.version = (e.version ?? 1) + 1; e.versionNonce = Math.floor(Math.random() * 2 ** 31) }
const bind = (e: El, id: string, type: string) => { e.boundElements = [...(e.boundElements ?? []), { id, type }]; touch(e) }

const shaped = (n: Pick<DNode, 'shape'>) => ({ type: typeOf[n.shape], roundness: n.shape === 'box' ? { type: 3 } : null, customData: n.shape === 'store' ? { shape: 'store' } : undefined })
const toned = (tone: Tone | null) => (tone ? { backgroundColor: COLOUR[tone][0], strokeColor: COLOUR[tone][1], fillStyle: 'solid' } : { backgroundColor: 'transparent', strokeColor: INK })

function newBox(n: DNode, x: number, y: number): El[] {
  const { w, h } = sizeIn(n.shape)
  return make({
    id: `n-${n.id}`, ...shaped(n), ...toned(n.tone), x, y, width: w, height: h, roughness: 0,
    label: { text: n.label, fontSize: 18, fontFamily: FONT_FAMILY.Nunito, strokeColor: INK },
  })
}

/** New words on a box, in its own font, wrapped to fit and centred; the box grows when they need it. */
function writeOn(box: El, label: string, all: El[]) {
  const old = labelIn(box, all)
  const fresh = make({ type: box.type, id: 'tmp', x: box.x, y: box.y, width: box.width, height: box.height, label: { text: label, fontSize: old?.fontSize ?? 18, fontFamily: old?.fontFamily ?? FONT_FAMILY.Nunito } })
  const text = fresh.find(e => e.type === 'text')!, grown = fresh.find(e => e.type !== 'text')!
  box.height = Math.max(box.height, grown.height); touch(box)
  if (old) { const { text: t, originalText, x, y, width, height } = text; Object.assign(old, { text: t, originalText, x, y, width, height }); touch(old); return }
  all.push({ ...text, containerId: box.id })
  bind(box, text.id, 'text')
}

const middle = (e: El) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })
function moveTo(box: El, x: number, y: number, all: El[]) {
  const text = labelIn(box, all), dx = x - box.x, dy = y - box.y
  for (const e of text ? [box, text] : [box]) { e.x += dx; e.y += dy; touch(e) }
}

/* ── Arrows ── */

type P = { x: number; y: number }
/** Where a line from a box's middle towards a point leaves the box, a little outside it. */
function leaves(box: El, to: P): P {
  const c = middle(box), dx = to.x - c.x, dy = to.y - c.y, long = Math.hypot(dx, dy) || 1, rx = box.width / 2, ry = box.height / 2
  const t = box.type === 'ellipse' ? 1 / Math.hypot(dx / rx, dy / ry) : box.type === 'diamond' ? 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry) : Math.min(rx / Math.abs(dx || 1e-9), ry / Math.abs(dy || 1e-9))
  const k = Math.min(0.49, t + 5 / long)
  return { x: c.x + dx * k, y: c.y + dy * k }
}
/** Whether the line between two points runs through a box. */
function crosses(a: P, b: P, r: El): boolean {
  let from = 0, to = 1
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, r.x - 6, r.x + r.width + 6], [a.y, b.y - a.y, r.y - 6, r.y + r.height + 6]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue }
    const t1 = (lo - p) / d, t2 = (hi - p) / d
    from = Math.max(from, Math.min(t1, t2)); to = Math.min(to, Math.max(t1, t2))
  }
  return from < to
}

/** The way from one box to another: straight, or round what is between them, or beside the arrow that comes back. */
function wayBetween(a: El, b: El, boxes: El[], back: boolean): P[] {
  const A = middle(a), B = middle(b), between = boxes.filter(o => o !== a && o !== b && crosses(A, B, o))
  if (!between.length && !back) return [leaves(a, B), leaves(b, A)]
  const round = [a, b, ...between], mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }
  const bend = Math.abs(B.y - A.y) >= Math.abs(B.x - A.x)
    ? { x: between.length ? Math.max(...round.map(r => r.x + r.width)) + 48 : mid.x + a.width / 2 + 24, y: mid.y }
    : { x: mid.x, y: between.length ? Math.max(...round.map(r => r.y + r.height)) + 48 : mid.y + a.height / 2 + 36 }
  return [leaves(a, bend), bend, leaves(b, bend)]
}
function setWay(line: El, way: P[]) {
  const [o] = way, xs = way.map(p => p.x), ys = way.map(p => p.y)
  Object.assign(line, {
    x: o.x, y: o.y, points: way.map(p => [p.x - o.x, p.y - o.y]), roundness: way.length > 2 ? { type: 2 } : null,
    width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
  })
  touch(line)
}
/** An arrow's label goes on its middle. */
function centreLabel(line: El, text: El | undefined) {
  if (!text) return
  const p = line.points!, i = p.length / 2
  const m = p.length % 2 ? p[(p.length - 1) / 2] : [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2]
  text.x = line.x + m[0] - text.width / 2; text.y = line.y + m[1] - text.height / 2
  touch(text)
}
const dressed = (e: DEdge) => ({ strokeStyle: e.dashed ? 'dashed' : 'solid', strokeWidth: e.thick ? 4 : 2 })

function labelLine(line: El, label: string, all: El[]) {
  const old = labelIn(line, all)
  if (!label) {
    if (old) { all.splice(all.indexOf(old), 1); line.boundElements = (line.boundElements ?? []).filter(b => b.id !== old.id) }
    return
  }
  const fresh = make({ type: 'arrow', id: 'tmp', x: line.x, y: line.y, width: 400, height: 0.01, label: { text: label, fontSize: old?.fontSize ?? 16, fontFamily: old?.fontFamily ?? FONT_FAMILY.Nunito } }).find(e => e.type === 'text')!
  if (old) Object.assign(old, { text: fresh.text, originalText: fresh.originalText, width: fresh.width, height: fresh.height })
  else { all.push({ ...fresh, containerId: line.id }); bind(line, fresh.id, 'text') }
  centreLabel(line, labelIn(line, all))
}

function join(e: DEdge, a: El, b: El, all: El[]) {
  const back = all.some(l => l.type === 'arrow' && l.startBinding?.elementId === b.id && l.endBinding?.elementId === a.id)
  const id = `e-${Math.random().toString(36).slice(2, 12)}`
  const [line] = make({ type: 'arrow', id, x: 0, y: 0, width: 1, height: 1, roughness: 0, ...dressed(e), endArrowhead: e.arrow ? 'arrow' : null })
  setWay(line, wayBetween(a, b, all.filter(o => isBox(o)), back))
  Object.assign(line, { startBinding: { elementId: a.id, focus: 0, gap: 5 }, endBinding: { elementId: b.id, focus: 0, gap: 5 } })
  all.push(line)
  bind(a, id, 'arrow'); bind(b, id, 'arrow')
  if (e.label) labelLine(line, e.label, all)
}

/* ── The whole ── */

/** Lays a drawing's boxes out afresh, from where they start now, and draws the arrows between them again. */
function layOut(all: El[], d: Diagram) {
  const { boxes, lines } = readDrawing(all), list = [...boxes.values()]
  if (!list.length) return
  const left = Math.min(...list.map(b => b.x)), top = Math.min(...list.map(b => b.y))
  // Boxes someone made larger need more room than the ones DevFlow draws.
  const usual = new Map(d.nodes.map(n => [n.id, sizeIn(n.shape)])), larger = (by: (b: El, s: { w: number; h: number }) => number) => K * Math.max(1, ...[...boxes].map(([name, b]) => by(b, usual.get(name) ?? sizeIn('box'))))
  const kx = larger((b, s) => b.width / s.w), ky = larger((b, s) => b.height / s.h)
  const placed = sceneOf({ ...d, at: new Map() }).nodes, x0 = Math.min(...placed.map(n => n.x)), y0 = Math.min(...placed.map(n => n.y))
  for (const n of placed) {
    const box = boxes.get(n.id)
    if (box) moveTo(box, left + (n.x - x0 + n.w / 2) * kx - box.width / 2, top + (n.y - y0 + n.h / 2) * ky - box.height / 2, all)
  }
  const done: string[] = []
  for (const { el } of lines) {
    const a = el.startBinding!.elementId, b = el.endBinding!.elementId, by = (id: string) => list.find(x => x.id === id)!
    if (a !== b) { setWay(el, wayBetween(by(a), by(b), list, done.includes(`${b} ${a}`))); centreLabel(el, labelIn(el, all)) }
    done.push(`${a} ${b}`)
  }
}

/** Puts what a text says into a drawing's elements. The ones it doesn't mention keep their place and look. */
export function change(elements: readonly unknown[], text: string): El[] {
  const now = parseAny(text)
  if (!now) throw new Error('DevFlow can’t read that diagram.')
  let all = structuredClone(elements) as El[]
  const was = readDrawing(all), c = changeBetween(parseAny(was.text)!, now)

  const drop = new Set(c.cut.map(i => was.lines[i].el.id))
  for (const name of c.gone) {
    const box = was.boxes.get(name)!
    drop.add(box.id)
    const label = labelIn(box, all)
    if (label) drop.add(label.id)
  }
  if (drop.size) {
    all = all.filter(e => !drop.has(e.id) && !(e.containerId && drop.has(e.containerId)))
    const here = new Set(all.map(e => e.id))
    for (const e of all) {
      if (e.boundElements?.some(b => !here.has(b.id))) { e.boundElements = e.boundElements.filter(b => here.has(b.id)); touch(e) }
      if (e.startBinding && !here.has(e.startBinding.elementId)) { e.startBinding = null; touch(e) }
      if (e.endBinding && !here.has(e.endBinding.elementId)) { e.endBinding = null; touch(e) }
    }
  }
  for (const b of c.boxes) {
    const el = was.boxes.get(b.now.id)!
    if (b.tone) { Object.assign(el, toned(b.now.tone)); touch(el) }
    if (b.shape) { Object.assign(el, shaped(b.now)); touch(el) }
    if (b.label || (b.shape && labelIn(el, all))) writeOn(el, b.now.label, all)
  }
  for (const l of c.lines) {
    const { el, turned } = was.lines[l.index], head = l.now.arrow ? el.endArrowhead || el.startArrowhead || 'arrow' : null
    Object.assign(el, dressed(l.now), turned ? { startArrowhead: head } : { endArrowhead: head, ...(head ? {} : { startArrowhead: null }) })
    touch(el)
    if (l.label) labelLine(el, l.now.label, all)
  }

  const boxes = new Map([...was.boxes].filter(([name]) => !c.gone.includes(name)))
  const put = (n: DNode, x: number, y: number) => { const made = newBox(n, x, y); all.push(...made); boxes.set(n.id, made[0]) }
  const across = /LR|RL/.test(now.dir), solid = () => all.filter(e => e.type !== 'arrow' && e.type !== 'line' && !e.containerId)
  if (!boxes.size) {
    // Nothing to go by yet: laid out as a whole, under whatever was sketched already.
    const scene = sceneOf(now), under = all.length ? Math.max(...all.map(e => e.y + e.height)) + 60 : 0, x = all.length ? Math.min(...all.map(e => e.x)) : 0
    for (const n of scene.nodes) { const s = sizeIn(n.shape); put(n, x + (n.x + n.w / 2) * K - s.w / 2, under + (n.y + n.h / 2) * K - s.h / 2) }
  } else {
    let wait = c.fresh
    while (wait.length) {
      // Next to a box it is joined to, when there is one; the ones without any come last, underneath.
      const near = (n: DNode) => now.edges.find(e => (e.to === n.id && boxes.has(e.from)) || (e.from === n.id && boxes.has(e.to)))
      const n = wait.find(near) ?? wait[0], e = near(n), { w, h } = sizeIn(n.shape)
      let x: number, y: number
      if (e) {
        const after = e.to === n.id, by = boxes.get(after ? e.from : e.to)!, m = middle(by)
        x = across ? (after ? by.x + by.width + 110 : by.x - 110 - w) : m.x - w / 2
        y = across ? m.y - h / 2 : after ? by.y + by.height + 76 : by.y - 76 - h
      } else { const s = solid(); x = Math.min(...s.map(o => o.x)); y = Math.max(...s.map(o => o.y + o.height)) + 76 }
      const hit = () => solid().some(o => x < o.x + o.width + 16 && x + w + 16 > o.x && y < o.y + o.height + 16 && y + h + 16 > o.y)
      for (let i = 0; i < 80 && hit(); i++) { if (across && e) y += 30; else x += 40 }
      put(n, x, y)
      wait = wait.filter(o => o !== n)
    }
  }
  for (const e of c.joined) { const a = boxes.get(e.from), b = boxes.get(e.to); if (a && b && a !== b) join(e, a, b, all) }
  if (c.turned) layOut(all, now)
  return settled(all)
}

/** Elements in an order Excalidraw accepts, after some were added or taken out. */
const settled = (all: El[]) => restoreElements(all.map(e => ({ ...e, index: null })) as never, null) as unknown as El[]

/** The same drawing with its boxes laid out again. */
export function tidy(elements: readonly unknown[]): El[] {
  const all = structuredClone(elements) as El[]
  layOut(all, parseAny(readDrawing(all).text)!)
  return settled(all)
}

/** Diagram text as a drawing, or put into the one given. */
export async function draw(text: string, svg?: string): Promise<string> {
  await fontReady()
  const scene = svg ? await loadFromBlob(new Blob([svg], { type: MIME_TYPES.svg }), null, null) : null
  return svgOf(change(scene?.elements ?? [], text) as never, {}, scene?.files ?? null)
}
