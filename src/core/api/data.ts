/** The rows of a run's data file: JSON (a list of objects) or CSV with names in the first line. Throws in plain words. */
export function readRows(text: string): Record<string, string>[] {
  const t = text.replace(/^\uFEFF/, '')
  if (/^\s*[[{]/.test(t)) {
    let list: unknown
    try { list = JSON.parse(t) } catch { throw new Error('This isn’t valid JSON.') }
    if (!Array.isArray(list) || !list.length || list.some(x => !x || typeof x !== 'object' || Array.isArray(x))) throw new Error('The file has to be a list of objects, one for each round.')
    return list.map(x => Object.fromEntries(Object.entries(x as object).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])))
  }
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const end = () => { rows.at(-1)!.push(cell); cell = '' }
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"' && !cell) quoted = true
    else if (c === ',') end()
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; end(); rows.push([]) }
    else cell += c
  }
  end()
  const [names, ...rest] = rows.filter(r => r.some(x => x.trim()))
  if (!names || !rest.length) throw new Error('The file has no rows. The first line has the names, each line after it is a round.')
  return rest.map(r => Object.fromEntries(names.map((n, i) => [n.trim(), r[i] ?? ''])))
}
