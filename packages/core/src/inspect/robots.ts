/** One group of rules of a robots.txt, for the crawlers it names. */
interface Rules { agents: string[]; rules: { allow: boolean; path: string }[] }
export function readRobots(text: string): { groups: Rules[]; sitemaps: string[] } {
  const groups: Rules[] = [], sitemaps: string[] = []
  let open = false
  for (const raw of text.slice(0, 500_000).split(/\r?\n/)) {
    const [, key, value] = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*/, '')) ?? []
    if (!key) continue
    const k = key.toLowerCase()
    if (k === 'sitemap') { if (value) sitemaps.push(value); continue }
    if (k === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] })
      groups.at(-1)!.agents.push(value.toLowerCase()); open = true
    } else if (k === 'allow' || k === 'disallow') {
      open = false
      if (value) groups.at(-1)?.rules.push({ allow: k === 'allow', path: value })
    }
  }
  return { groups, sitemaps }
}
const fits = (rule: string, path: string) => {
  const end = rule.endsWith('$'), parts = (end ? rule.slice(0, -1) : rule).split('*')
  if (!path.startsWith(parts[0])) return false
  let at = parts[0].length
  for (const [i, part] of parts.entries()) {
    if (!i) continue
    // The last piece before a `$` has to be at the very end.
    const to = end && i === parts.length - 1 ? (path.length - part.length >= at && path.endsWith(part) ? path.length - part.length : -1) : path.indexOf(part, at)
    if (to < 0) return false
    at = to + part.length
  }
  return !end || at === path.length
}
/** May Google read this path? The longest rule that fits decides; as long, allowing wins. `path` with its query. */
export function mayRead(text: string, path: string): boolean {
  const { groups } = readRobots(text), named = groups.filter(g => g.agents.includes('googlebot'))
  const rules = (named.length ? named : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules).filter(r => fits(r.path, path))
  const [best] = rules.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))
  return !best || best.allow
}
