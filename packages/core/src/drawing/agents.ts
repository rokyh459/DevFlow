import { db } from '../database/db'
import { ActionError } from '../actions/registry'
import { drawAnywhere } from './offscreen'
import { drawingName, elementsIn, isDrawing, parseAny, readDrawing, revOf } from './scene'

/**
 * Drawings as agents see them: in a doc they read, each drawing is a ```mermaid block that says which drawing it is
 * (`drawing="<doc id>" rev="…"`). Sent back, what changed in the text is put into the drawing; a block without a drawing
 * becomes one.
 */

type Block = { indent: string; info: string; text: string }
/** Goes over a doc's lines: `line` for those outside code blocks, `block` for each ```mermaid block. */
async function walk(body: string, how: { line?: (l: string) => Promise<string>; block?: (b: Block) => Promise<string | null> }) {
  const lines = body.split('\n'), out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const open = /^( {0,3})(`{3,}|~{3,})\s*(.*)$/.exec(lines[i])
    if (!open) { out.push(how.line ? await how.line(lines[i]) : lines[i]); continue }
    let end = i + 1
    while (end < lines.length && !(lines[end].trim().startsWith(open[2]) && /^(`+|~+)$/.test(lines[end].trim()))) end++
    const whole = lines.slice(i, end + 1)
    const made = how.block && /^mermaid\b/.test(open[3]) ? await how.block({ indent: open[1], info: open[3].slice(7), text: lines.slice(i + 1, end).join('\n') }) : null
    out.push(...(made === null ? whole : [made]))
    i = end
  }
  return out.join('\n')
}
const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]])) as Record<string, string | undefined>
const fence = (id: string, text: string, title?: string, width?: string) => `\`\`\`mermaid drawing="${id}" rev="${revOf(text)}"${title ? ` title="${title.replace(/"/g, '”')}"` : ''}${width ? ` width="${width}"` : ''}`

/** A kept drawing as text, or null when the file isn't one, or isn't on this device. */
export async function drawingText(id: string): Promise<string | null> {
  const doc = await db.docs.get(id)
  if (!doc || doc.deletedAt || !isDrawing(doc.file)) return null
  const all = await db.files.get(id).then(row => (row ? elementsIn(row.data) : null))
  return all && readDrawing(all).text
}
const PICTURE = /^( {0,3})(?:!\[([^\]]*)\]\(file:([\w-]+)\)|::image\{([^}]*)\})\s*$/

/** A doc's text with its drawings written out. */
export const forAgent = (body: string) => walk(body, {
  async line(l) {
    const m = PICTURE.exec(l)
    if (!m) return l
    const a = m[4] ? attrs(m[4]) : { alt: m[2], src: `file:${m[3]}` }, id = /^file:([\w-]+)$/.exec(a.src ?? '')?.[1]
    const text = id ? await drawingText(id) : null
    return text === null ? l : `${m[1]}${fence(id!, text, a.alt, a.width)}\n${text}\n${m[1]}\`\`\``
  },
})

/** A drawing's bytes, as UTF-8 text and back. */
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)))
const toBase64 = (s: string) => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(out) }

export interface Placed { title: string; projectId: string | null; folderId: string | null }
/**
 * A doc an agent sends, with its diagrams drawn: new ones as drawings of the project, changed ones put into the drawing
 * they came from. `before`: the doc's text until now. `run` does an action in the agent's name.
 */
export async function fromAgent(body: string, before: string, place: Placed, run: (action: string, input: unknown) => Promise<unknown>) {
  // The drawings this doc has now: only these can be changed through it.
  const mine = new Map<string, string>(), taken = new Set<string>()
  await walk(before, { async line(l) { const id = /\bfile:([\w-]+)/.exec(PICTURE.test(l) ? l : '')?.[1], text = id && await drawingText(id); if (id && text) mine.set(id, text); return l } })
  await walk(body, {
    async line(l) { const id = /\bfile:([\w-]+)/.exec(PICTURE.test(l) ? l : '')?.[1]; if (id) taken.add(id); return l },
    async block(b) { const id = attrs(b.info).drawing; if (id) taken.add(id); return null },
  })
  /** A block that lost its mark, but says what a drawing of this doc says, or has most of its boxes. */
  const meant = (text: string) => {
    const names = new Set(parseAny(text)!.nodes.map(n => `${n.id} ${n.label}`)), free = [...mine].filter(([id]) => !taken.has(id))
    return free.find(([, t]) => revOf(t) === revOf(text)) ?? free.find(([, t]) => { const had = parseAny(t)!.nodes; return had.length > 1 && had.filter(n => names.has(`${n.id} ${n.label}`)).length * 2 > had.length })
  }

  const drawn: string[] = []
  const work: { id: string | null; text: string; svg: string }[] = []
  const planned: { out: (id: string) => string; work?: number; id?: string; title?: string; width?: string; text: string }[] = []
  // Everything is drawn before anything is kept, so a diagram that can't be drawn leaves nothing half done.
  const text = await walk(body, {
    async block({ indent, info, text }) {
      const a = attrs(info), parsed = parseAny(text)
      let id = a.drawing
      if (!parsed) {
        if (id) throw new ActionError(`The diagram with drawing="${id}" isn’t a flowchart DevFlow can read. Keep to the form guide({ topic: "docs" }) shows.`)
        return null // another kind of Mermaid stays as its text
      }
      let now = id ? mine.get(id) : undefined
      if (!id) { const m = meant(text); if (m) { [id, now] = m; taken.add(id) } }
      const alt = (a.title ?? '').replace(/[[\]]/g, '')
      const out = (file: string) => (a.width ? `${indent}::image{src="file:${file}"${alt ? ` alt="${alt}"` : ''} width="${a.width}"}` : `${indent}![${alt}](file:${file})`)
      const keep = (p: Omit<(typeof planned)[number], 'out' | 'text'>) => { planned.push({ out, text, title: alt, width: a.width, ...p }); return `\u0000${planned.length - 1}\u0000` }
      if (id && (revOf(text) === a.rev || (now && revOf(text) === revOf(now))) && (now || await drawingText(id) !== null)) return keep({ id })
      if (id && now) {
        if (a.rev && a.rev !== revOf(now)) throw new ActionError(`The diagram with drawing="${id}" was changed since you read it. Get the doc again and make your change in the text it has now.`, 'conflict')
        const doc = await db.docs.get(id), row = await db.files.get(id)
        work.push({ id: (doc?.file?.store ?? 'github') === 'github' ? id : null, text, svg: await drawAnywhere(text, fromBase64(row!.data)) })
        return keep({ work: work.length - 1 })
      }
      if (!parsed.nodes.length) return null
      try { work.push({ id: null, text, svg: await drawAnywhere(text) }) } catch { return null } // shown from its text instead
      return keep({ work: work.length - 1 })
    },
  })
  const ids: string[] = []
  for (const w of work) {
    const data = toBase64(w.svg)
    if (w.id) { await run('doc.replaceFile', { id: w.id, data, mime: 'image/svg+xml' }); ids.push(w.id) }
    else {
      const made = await run('doc.attach', { projectId: place.projectId, folderId: place.folderId, name: drawingName(place.title), mime: 'image/svg+xml', data })
      ids.push((made as { id: string }).id)
    }
  }
  for (const p of planned) {
    if (p.work === undefined) continue
    const id = ids[p.work]
    drawn.push(fence(id, await drawingText(id) ?? p.text, p.title, p.width))
  }
  return { body: text.replace(/\u0000(\d+)\u0000/g, (_, n) => { const p = planned[Number(n)]; return p.out(p.id ?? ids[p.work!]) }), drawn }
}
