/** GitHub's unified diff of one file, as lines with their numbers on each side. */

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx'
  /** Line number before the change (del, ctx). */
  old: number | null
  /** Line number after the change (add, ctx). */
  new: number | null
  text: string
  /** Its place in the patch, counted from the first hunk header (what review comments call `position`). */
  position: number
}
export interface Hunk { header: string; oldStart: number; newStart: number; lines: DiffLine[] }

const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/

export function parsePatch(patch: string | null | undefined): Hunk[] {
  if (!patch) return []
  const hunks: Hunk[] = []
  let oldN = 0, newN = 0, position = 0
  for (const raw of patch.split('\n')) {
    const h = HEADER.exec(raw)
    if (h) {
      if (hunks.length) position++
      oldN = Number(h[1]); newN = Number(h[3])
      hunks.push({ header: h[5] ?? '', oldStart: oldN, newStart: newN, lines: [] })
      continue
    }
    const hunk = hunks[hunks.length - 1]
    if (!hunk || raw.startsWith('\\')) continue // "\ No newline at end of file"
    position++
    const sign = raw[0], text = raw.slice(1)
    if (sign === '+') hunk.lines.push({ kind: 'add', old: null, new: newN++, text, position })
    else if (sign === '-') hunk.lines.push({ kind: 'del', old: oldN++, new: null, text, position })
    else hunk.lines.push({ kind: 'ctx', old: oldN++, new: newN++, text, position })
  }
  return hunks
}

/** Rows for a side-by-side view: removed lines across from the added lines that replaced them. */
export function splitRows(lines: DiffLine[]): { left: DiffLine | null; right: DiffLine | null }[] {
  const rows: { left: DiffLine | null; right: DiffLine | null }[] = []
  for (let i = 0; i < lines.length;) {
    if (lines[i].kind === 'ctx') { rows.push({ left: lines[i], right: lines[i] }); i++; continue }
    const dels: DiffLine[] = [], adds: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'del') dels.push(lines[i++])
    while (i < lines.length && lines[i].kind === 'add') adds.push(lines[i++])
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ left: dels[k] ?? null, right: adds[k] ?? null })
  }
  return rows
}

/** The language highlight.js knows a file by, from its name. */
export function languageOf(path: string): string | null {
  const name = path.split('/').pop()!.toLowerCase()
  if (name === 'dockerfile') return 'bash'
  if (name === 'makefile') return 'bash'
  const ext = name.includes('.') ? name.split('.').pop()! : ''
  const map: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    json: 'json', jsonc: 'json', sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', css: 'css', scss: 'css', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', vue: 'xml',
    py: 'python', rs: 'rust', go: 'go', yml: 'yaml', yaml: 'yaml', sql: 'sql', md: 'markdown', mdx: 'markdown', diff: 'diff', patch: 'diff',
    java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift', rb: 'ruby', php: 'php', toml: 'yaml',
  }
  return map[ext] ?? null
}
