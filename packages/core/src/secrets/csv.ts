/** The rows of a CSV file (RFC 4180): quotes, quotes in quotes, and line breaks in a value. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], value = '', quoted = false
  const end = () => { row.push(value); value = '' }
  const endRow = () => { end(); if (row.some(v => v)) rows.push(row); row = [] }
  const t = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (t[i + 1] === '"') { value += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !value) quoted = true
    else if (c === ',') end()
    else if (c === '\n') endRow()
    else if (c !== '\r') value += c
  }
  if (value || row.length) endRow()
  return rows
}
/** A value a spreadsheet would run as a formula is left as it is: a changed password is worse, and the file is for password managers. */
export const writeCsv = (rows: string[][]) => rows.map(r => r.map(v => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(',')).join('\r\n') + '\r\n'
