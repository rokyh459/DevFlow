import { ERD_BIG, erdOutline, erdRev } from './outline'
import { parseErd } from './parse'

/*
 * An ER diagram in a doc: a ```erd block of its Markdown, with the diagram's text inside. Where the tables stand is in the
 * block's first line (`places="users:0,20 posts:380,20"`), which only DevFlow reads: agents never see or send it.
 */

export type Places = Record<string, [number, number]>
export interface ErdPicture { text: string; places: Places; title?: string }
export interface ErdBlock extends ErdPicture { /** Where the whole block is in the doc. */ from: number; to: number; /** What every line of it starts with: it can be in a list or a quote. */ indent: string; info: Record<string, string> }

const attrsOf = (s: string) => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]])) as Record<string, string>
export function placesFrom(s = ''): Places {
  const out: Places = {}
  for (const part of s.split(' ')) {
    const m = /^(.+):(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(part)
    if (m) try { out[decodeURIComponent(m[1])] = [Number(m[2]), Number(m[3])] } catch { /* not a name DevFlow wrote: it gets a new place */ }
  }
  return out
}
export const placesText = (places: Places) => Object.entries(places).map(([name, [x, y]]) => `${encodeURIComponent(name)}:${Math.round(x)},${Math.round(y)}`).join(' ')

export function erdFence({ text, places, title }: ErdPicture, indent = '', more = ''): string {
  const body = text.replace(/\n+$/, ''), ticks = '`'.repeat(Math.max(3, ...[...body.matchAll(/`{3,}/g)].map(m => m[0].length + 1))), at = placesText(places)
  const info = `${title ? ` title="${title.replace(/"/g, '”').replace(/[`\n]/g, ' ')}"` : ''}${at ? ` places="${at}"` : ''}${more}`
  return [`${ticks}erd${info}`, ...body.split('\n'), ticks].map(l => (l ? indent + l : indent.trimEnd())).join('\n')
}

/** The ER diagrams of a doc, in order. One inside another code block is an example, not a diagram. */
export function erdBlocks(body: string): ErdBlock[] {
  const lines = body.split('\n'), out: ErdBlock[] = []
  let at = 0
  for (let i = 0; i < lines.length; i++) {
    const open = /^((?:\s|> ?)*)(`{3,}|~{3,})\s*(.*)$/.exec(lines[i])
    if (!open) { at += lines[i].length + 1; continue }
    const bare = (l: string) => (l.startsWith(open[1]) ? l.slice(open[1].length) : l.replace(/^(?:\s|> ?)*/, ''))
    let end = i + 1
    while (end < lines.length && !(bare(lines[end]).trim().startsWith(open[2]) && /^(`+|~+)$/.test(bare(lines[end]).trim()))) end++
    const whole = lines.slice(i, end + 1).join('\n')
    if (/^erd(\s|$)/.test(open[3])) {
      const info = attrsOf(open[3])
      out.push({ from: at, to: at + whole.length, indent: open[1], info, text: lines.slice(i + 1, end).map(bare).join('\n'), places: placesFrom(info.places), ...(info.title ? { title: info.title } : {}) })
    }
    at += whole.length + 1
    i = end
  }
  return out
}
/** The doc with its diagrams as `put` says; undefined leaves one as it is. */
export function putBlocks(body: string, put: (b: ErdBlock, i: number) => string | undefined): string {
  let out = body
  erdBlocks(body).map((b, i) => ({ b, made: put(b, i) })).reverse().forEach(({ b, made }) => { if (made !== undefined) out = out.slice(0, b.from) + made + out.slice(b.to) })
  return out
}
export const addBlock = (body: string, p: ErdPicture) => `${body.trimEnd()}${body.trim() ? '\n\n' : ''}${erdFence(p)}\n`

/** A doc as an agent reads it: each diagram with its `rev`, without places. A large one is only an outline: erd_read has the rest. */
export const erdForAgent = (body: string) => putBlocks(body, b => {
  const big = b.text.length > ERD_BIG
  return erdFence({ text: big ? erdOutline(b.text, 'names') : b.text, places: {}, title: b.title }, b.indent, ` rev="${erdRev(b.text)}"${big ? ' outline="names only: read and change it with erd_read and erd_edit"' : ''}`)
})

/**
 * A doc an agent sends, with what it wasn't shown put back: where the tables stand, and the text of a diagram it only saw
 * the outline of. `problem` says why it can't be: the diagram was changed after it was read.
 */
export function erdFromAgent(body: string, before: string): { body: string; problem?: string } {
  const mine = erdBlocks(before).map(b => ({ ...b, rev: erdRev(b.text), names: new Set(parseErd(b.text).tables.map(t => t.name)) })), used = new Set<number>()
  let problem: string | undefined
  // The ones that say which they are first, so that a new one that looks alike doesn't take their place.
  const sent = erdBlocks(body), from = sent.map(b => { const i = b.info.rev ? mine.findIndex((m, n) => m.rev === b.info.rev && !used.has(n)) : -1; if (i >= 0) used.add(i); return i })
  const out = putBlocks(body, (b, n) => {
    if (b.info.rev && from[n] < 0) { problem = 'An ER diagram in this doc was changed since you read it. Get the doc again, or change only the diagram with erd_edit.'; return undefined }
    let i = from[n]
    if (i < 0) {
      const names = parseErd(b.text).tables.map(t => t.name)
      i = mine.findIndex((m, k) => !used.has(k) && names.filter(x => m.names.has(x)).length * 2 > Math.max(names.length, m.names.size))
      if (i >= 0) used.add(i)
    }
    const old = i >= 0 ? mine[i] : undefined, text = b.info.outline !== undefined && old ? old.text : b.text
    return erdFence({ text, places: placesOf(text, old?.places ?? {}), title: b.title }, b.indent)
  })
  return problem ? { body, problem } : { body: out }
}
/** The places of the tables there are, in their order, so that the same ones are the same text. */
export const placesOf = (text: string, places: Places): Places => Object.fromEntries(parseErd(text).tables.filter(t => places[t.name]).map(t => [t.name, places[t.name]]))

/** Between 0.29.0 and 0.29.1 a diagram was a doc of its own kind: it becomes a doc with the diagram in it. */
export function fromErdDoc<T extends Record<string, unknown>>(doc: T): T {
  if (doc.format !== 'erd') return doc
  const { places, ...rest } = doc
  return { ...rest, format: 'md', template: 'blank', body: `${erdFence({ text: String(doc.body ?? ''), places: (places ?? {}) as Places })}\n` } as unknown as T
}
