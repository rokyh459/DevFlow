import { Marked, type Token, type Tokens } from 'marked'

/** The tasks a note describes: a heading with a list under it is a task with the items as its subtasks. */

export interface NoteTask { title: string; description: string; /** Ticked in the note. */ done: boolean; subtasks: NoteTask[] }

const marked = new Marked({ gfm: true, breaks: true })

/** Inline Markdown as the words it shows. */
const words = (tokens: Token[] = []): string => tokens.map(t =>
  t.type === 'br' ? '\n' : t.type === 'checkbox' ? '' : (t as Tokens.Strong).tokens?.length ? words((t as Tokens.Strong).tokens) : (t as Tokens.Text).text ?? t.raw).join('')
const line = (s: string) => s.replace(/\s+/g, ' ').trim()
const raw = (tokens: Token[]) => tokens.map(t => t.raw).join('').trim()

/** `deep`: lists inside an item become its subtasks; otherwise they stay with it, as its description. */
function itemsOf(list: Tokens.List, deep: boolean): NoteTask[] {
  return list.items.flatMap(item => {
    const [first, ...rest] = item.tokens.filter(t => t.type !== 'checkbox' && t.type !== 'space')
    const starts = first && (first.type === 'text' || first.type === 'paragraph' || first.type === 'heading')
    const [title, ...more] = (starts ? words((first as Tokens.Text).tokens ?? [first]) : '').trim().split('\n')
    const inner = starts ? rest : [first, ...rest].filter(t => !!t)
    const subtasks = deep ? inner.filter(t => t.type === 'list').flatMap(t => itemsOf(t as Tokens.List, false)) : []
    const description = [more.join('\n').trim(), raw(inner.filter(t => !deep || t.type !== 'list'))].filter(Boolean).join('\n\n')
    const task = { title: line(title), description, done: !!item.checked, subtasks }
    // An item with nothing on its line isn't a task; what is inside it may be.
    return task.title ? [task] : subtasks
  })
}

/** “Shopping:” or a line all in bold, right above a list, heads it as a heading does. */
const label = (t: Tokens.Paragraph) => {
  const text = words(t.tokens).trim()
  return !text.includes('\n') && (text.endsWith(':') || (t.tokens.length === 1 && t.tokens[0].type === 'strong')) ? text.replace(/:$/, '').trim() : ''
}

/**
 * The tasks in a note. Lists before any heading belong to its title. With neither, each item is a task, and the list inside
 * an item its subtasks. What is written between a heading and its list describes the task.
 */
export function tasksIn({ title, body }: { title: string; body: string }): NoteTask[] {
  const out: NoteTask[] = []
  const under = (name: string) => ({ name, text: [] as string[], task: null as NoteTask | null })
  let here = under(line(title))
  const tokens = marked.lexer(body.replace(/\r\n?/g, '\n')).filter(t => t.type !== 'space')
  tokens.forEach((t, i) => {
    if (t.type === 'heading') { here = under(line(words((t as Tokens.Heading).tokens))); return }
    if (t.type === 'list') {
      const before = tokens[i - 1], own = before?.type === 'paragraph' ? label(before as Tokens.Paragraph) : ''
      const items = itemsOf(t as Tokens.List, !own && !here.name)
      if (!items.length) return
      if (own) { out.push({ title: own, description: '', done: false, subtasks: items }); return }
      if (!here.name) { out.push(...items); return }
      if (!here.task) out.push(here.task = { title: here.name, description: here.text.join('\n\n'), done: false, subtasks: [] })
      here.task.subtasks.push(...items)
      return
    }
    const heads = t.type === 'paragraph' && tokens[i + 1]?.type === 'list' && label(t as Tokens.Paragraph)
    if (!here.task && !heads && t.type !== 'hr') here.text.push(t.raw.trim())
  })
  return out
}
/** The same, and for a note without lists the note itself as one task: its title or first line, described by the rest. */
export function tasksOf(note: { title: string; body: string }): NoteTask[] {
  const found = tasksIn(note)
  if (found.length) return found
  const body = note.body.trim(), named = line(note.title), [first, ...rest] = body.split('\n')
  const title = named || line(words(marked.lexer(first)))
  return title ? [{ title, description: named ? body : rest.join('\n').trim(), done: false, subtasks: [] }] : []
}
export const countTasks = (tasks: NoteTask[]): number => tasks.reduce((n, t) => n + 1 + countTasks(t.subtasks), 0)

const CHECK = /^(\s*(?:>\s?)*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\](?=\s)/
/** The note's text with its `index`th checkbox ticked or not. Null when that isn't a checkbox in the text. */
export function tick(body: string, index: number, on: boolean, total: number): string | null {
  const lines = body.split('\n'), at: number[] = []
  let code: string | null = null
  lines.forEach((l, i) => {
    const fence = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]
    if (code) { if (fence && fence[0] === code[0] && fence.length >= code.length) code = null; return }
    if (fence) { code = fence; return }
    if (CHECK.test(l)) at.push(i)
  })
  // Read another way than it is shown: better not to touch it.
  if (at.length !== total || at[index] === undefined) return null
  lines[at[index]] = lines[at[index]].replace(CHECK, `$1[${on ? 'x' : ' '}]`)
  return lines.join('\n')
}

/* ── The list they are put in order in, before they are made: rows, each a task or a subtask of the last task above it ── */

export interface Placed { key: string; depth: 0 | 1 }
/** The row and, for a task, the subtasks under it: they move together. */
export function blockOf<R extends Placed>(rows: R[], key: string): R[] {
  const i = rows.findIndex(r => r.key === key)
  if (i < 0) return []
  let end = i + 1
  if (rows[i].depth === 0) while (rows[end]?.depth === 1) end++
  return rows.slice(i, end)
}
/**
 * Moves a row to before the `index`th of the others, as a task or a subtask where it can be one: the first row is a task,
 * among subtasks it is one, and a task that has subtasks goes between tasks.
 */
export function place<R extends Placed>(rows: R[], key: string, index: number, depth: number): R[] {
  const block = blockOf(rows, key), rest = rows.filter(r => !block.includes(r))
  if (!block.length) return rows
  const between = (i: number) => i >= rest.length || rest[i].depth === 0
  let i = Math.max(0, Math.min(index, rest.length)), as: 0 | 1 = 0
  if (block.length > 1) {
    const ends = Array.from({ length: rest.length + 1 }, (_, n) => n).filter(between)
    i = ends.reduce((best, n) => (Math.abs(n - i) < Math.abs(best - i) ? n : best), ends[0])
  } else as = i > 0 && (!between(i) || depth > 0) ? 1 : 0
  // A subtask moved to where no task is above it leaves the ones under it without one.
  const moved = block.map((r, n) => (n ? r : { ...r, depth: as }))
  const next = [...rest.slice(0, i), ...moved, ...rest.slice(i)]
  return next[0]?.depth === 1 ? [{ ...next[0], depth: 0 }, ...next.slice(1)] : next
}
/** One step with the keyboard. */
export function nudge<R extends Placed>(rows: R[], key: string, to: 'up' | 'down' | 'in' | 'out'): R[] {
  const block = blockOf(rows, key), at = rows.indexOf(block[0]), rest = rows.filter(r => !block.includes(r))
  if (!block.length) return rows
  const { depth } = block[0]
  if (to === 'in') return block.length > 1 ? rows : place(rows, key, at, 1)
  if (to === 'out') { let i = at; while (rest[i]?.depth === 1) i++; return depth ? place(rows, key, i, 0) : rows }
  let i = at + (to === 'up' ? -1 : 1)
  if (block.length > 1) while (i > 0 && i < rest.length && rest[i].depth === 1) i += to === 'up' ? -1 : 1
  return i < 0 || i > rest.length ? rows : place(rows, key, i, depth)
}
