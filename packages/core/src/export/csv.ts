const cell = (v: unknown) => {
  const s = v == null ? '' : String(v), safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s // a spreadsheet would run it as a formula
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
/** Rows for a spreadsheet, the first with the names. The mark at the start tells Excel that it is UTF-8. */
export const toSheet = (rows: unknown[][]) => `\uFEFF${rows.map(r => r.map(cell).join(',')).join('\r\n')}`
