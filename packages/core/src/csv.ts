/** The cells of a CSV file, line by line, without its empty lines. `by` is what stands between them. */
export function readCsv(text: string, by = ','): string[][] {
  const t = text.replace(/^\uFEFF/, ''), rows: string[][] = [[]]
  let cell = '', quoted = false
  const end = () => { rows.at(-1)!.push(cell); cell = '' }
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c }
    else if (c === '"' && !cell) quoted = true
    else if (c === by) end()
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; end(); rows.push([]) }
    else cell += c
  }
  end()
  return rows.filter(r => r.some(x => x.trim()))
}

/** What stands between the cells: a comma, or a semicolon or tab as some countries and banks have it. */
export function csvBy(text: string): string {
  const head = text.slice(0, 4000).split(/\r?\n/).slice(0, 10).join('\n').replace(/"[^"]*"/g, ''), count = (c: string) => head.split(c).length
  return [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]
}
