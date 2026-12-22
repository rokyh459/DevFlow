/**
 * Links from one text to a task, doc or note: ordinary Markdown links to `#/open/<kind>/<id>`, so they stay right when
 * what they point at moves to another project. Task keys in a text (“REL-7”) become `#/open/key/REL-7` where it is shown.
 */
export type LinkKind = 'task' | 'doc' | 'note' | 'key'
export const openPath = (kind: LinkKind, id: string) => `#/open/${kind}/${id}`
export function readLink(href: string): { kind: LinkKind; id: string } | null {
  const m = /^#\/open\/(task|doc|note|key)\/([\w-]+)$/.exec(href)
  return m && { kind: m[1] as LinkKind, id: m[2] }
}

const KEY = /(?<![\w/#-])([A-Z][A-Z0-9]{0,9})-([1-9]\d{0,5})(?![\w-])/g
/** The task keys in a plain text, for the projects there are. */
export function keysIn(text: string, projects: ReadonlySet<string>): { key: string; from: number; to: number }[] {
  if (!projects.size) return []
  return [...text.matchAll(KEY)].filter(m => projects.has(m[1])).map(m => ({ key: m[0], from: m.index, to: m.index + m[0].length }))
}

/** The same in HTML that is safe already: not in a link, nor in code. */
export function linkKeys(html: string, projects: ReadonlySet<string>): string {
  if (!projects.size) return html
  let inside = 0
  return html.replace(/<(?:"[^"]*"|[^">])*>|[^<]+/g, part => {
    if (part[0] === '<') {
      const m = /^<(\/?)(a|code|pre)\b/i.exec(part)
      if (m) inside += m[1] ? -1 : 1
      return part
    }
    if (inside > 0) return part
    let out = '', at = 0
    for (const { key, from, to } of keysIn(part, projects)) { out += `${part.slice(at, from)}<a class="key-link" href="${openPath('key', key)}">${key}</a>`; at = to }
    return out + part.slice(at)
  })
}

/** The keys of the projects there are now: for the editor and Markdown, which aren't told by the page they are on. */
let known: ReadonlySet<string> = new Set()
const heard = new Set<() => void>()
export const projectKeys = {
  get: () => known,
  set: (keys: string[]) => {
    if (keys.length === known.size && keys.every(k => known.has(k))) return
    known = new Set(keys)
    heard.forEach(f => f())
  },
  subscribe: (f: () => void) => { heard.add(f); return () => { heard.delete(f) } },
}
