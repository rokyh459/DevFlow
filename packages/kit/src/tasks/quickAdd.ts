import type { Project, Repeat } from '@devflow/core/model/schemas'
import { BLOCK_LABEL, type DayBlock } from '@devflow/core/model/dayBlock'
import { repeatText } from '@devflow/core/model/repeat'
import { addDays, dueLabel, todayIso } from '../data/format'

/*
 * What can be typed in an add-a-task line. `!high` sets the priority, `~s` the size, `#label` a label, `@DF` the
 * project, `due:fri`, `due:3d` or `due:2026-12-20` the date, `at:15:00` or `at:3pm` its time, `in:morning` its
 * part of the day, `every:week` or `every:2w` how often it comes back. Anything else, and anything that isn't one of these after all, is the title.
 */

export interface QuickFields { priority?: string; size?: string; dueDate?: string; dueTime?: string; dueBlock?: DayBlock; labels?: string[]; projectId?: string; repeat?: Repeat }
type Named = Pick<Project, 'id' | 'key' | 'name'>
export const HOW = 'Try !high, ~s, #label, due:fri, in:morning or every:week'

const PRIORITIES: Record<string, string> = { low: 'Low', medium: 'Medium', med: 'Medium', high: 'High', urgent: 'Urgent' }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const UNITS: Record<string, Repeat['unit']> = { d: 'day', day: 'day', w: 'week', week: 'week', m: 'month', month: 'month', y: 'year', year: 'year' }
const BLOCKS = Object.keys(BLOCK_LABEL) as DayBlock[]
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** What one word sets ("!high" → priority), or null when it's just a word. */
export function readWord(word: string, projects: readonly Named[] = []): QuickFields | null {
  const lower = word.toLowerCase()
  if (lower.startsWith('!') && PRIORITIES[lower.slice(1)]) return { priority: PRIORITIES[lower.slice(1)] }
  if (/^~(xs|s|m|l|xl)$/.test(lower)) return { size: lower.slice(1).toUpperCase() }
  // Starts with a letter: “#12” is an issue.
  if (/^#\p{L}[\p{L}\p{N}_-]*$/u.test(word)) return { labels: [word.slice(1)] }
  if (word.length > 1 && word.startsWith('@')) {
    const name = slug(word.slice(1))
    const found = projects.find(p => p.key.toLowerCase() === name) ?? projects.find(p => slug(p.name) === name)
    return found ? { projectId: found.id } : null
  }
  if (lower.startsWith('due:')) { const date = resolveDate(lower.slice(4)); return date ? { dueDate: date } : null }
  if (lower.startsWith('at:')) { const time = resolveTime(lower.slice(3)); return time ? { dueTime: time } : null }
  if (lower.startsWith('in:')) { const block = BLOCKS.find(b => b === lower.slice(3)); return block ? { dueBlock: block } : null }
  if (lower.startsWith('every:')) {
    const m = /^(\d{1,2})?([a-z]+?)s?$/.exec(lower.slice(6)), unit = m && UNITS[m[2]], every = Number(m?.[1] ?? 1)
    return unit && every >= 1 ? { repeat: { every, unit } } : null
  }
  return null
}

export function parseQuickAdd(text: string, projects: readonly Named[] = []): { title: string; fields: QuickFields } {
  const fields: QuickFields = {}
  const words: string[] = []
  for (const word of text.split(/\s+/)) {
    const set = readWord(word, projects)
    if (set?.labels) fields.labels = [...new Set([...(fields.labels ?? []), ...set.labels])]
    else if (set) Object.assign(fields, set)
    else words.push(word)
  }
  // A time or a part of the day is of a day.
  if ((fields.dueTime || fields.dueBlock) && !fields.dueDate) fields.dueDate = todayIso()
  return { title: words.join(' ').trim(), fields }
}

function resolveDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (s === 'today') return todayIso()
  if (s === 'tomorrow') return addDays(1)
  const wd = WEEKDAYS.findIndex(w => s.startsWith(w))
  if (wd >= 0) return addDays((wd - new Date().getDay() + 7) % 7 || 7)
  const n = /^(\d{1,4})([dw])$/.exec(s)
  return n ? addDays(Number(n[1]) * (n[2] === 'w' ? 7 : 1)) : null
}
function resolveTime(s: string): string | null {
  const m = /^(\d{1,2})(?::([0-5]\d))?(am|pm)?$/.exec(s)
  if (!m || (!m[2] && !m[3])) return null
  let h = Number(m[1])
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3] === 'pm' ? 12 : 0) }
  return h > 23 ? null : `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`
}

/** What was understood, in words. */
export const fieldText = (f: QuickFields, projects: readonly Named[] = []): string[] => [
  f.priority, f.size && `Size ${f.size}`, f.dueDate && dueLabel(f.dueDate, false, f.dueTime, f.dueBlock)?.text, f.repeat && repeatText(f.repeat),
  f.projectId && projects.find(p => p.id === f.projectId)?.name, ...(f.labels ?? []).map(l => `#${l}`),
].filter((x): x is string => !!x)

export interface Hint { insert: string; label: string }
/** What the word being typed could become. Nothing once it is one of them, so Enter adds the task. */
export function hintsFor(word: string, projects: readonly Named[], labels: readonly string[]): Hint[] {
  const lower = word.toLowerCase(), first = lower[0], rest = lower.slice(1)
  const starting = (list: Hint[]) => { const found = list.filter(h => h.insert.toLowerCase().startsWith(lower)); return found.some(h => h.insert.toLowerCase() === lower) ? [] : found }
  if (first === '!') return starting(['Urgent', 'High', 'Medium', 'Low'].map(p => ({ insert: `!${p.toLowerCase()}`, label: p })))
  if (first === '~') return starting(['XS', 'S', 'M', 'L', 'XL'].map(s => ({ insert: `~${s.toLowerCase()}`, label: `Size ${s}` })))
  if (first === '#') return starting(labels.filter(l => /^\p{L}[\p{L}\p{N}_-]*$/u.test(l)).map(l => ({ insert: `#${l}`, label: l }))).slice(0, 6)
  if (first === '@') return readWord(word, projects) ? [] : projects.filter(p => p.key.toLowerCase().startsWith(slug(rest)) || slug(p.name).includes(slug(rest))).slice(0, 6).map(p => ({ insert: `@${p.key}`, label: p.name }))
  if (lower.length >= 2 && 'due:'.startsWith(lower.slice(0, 4)) && lower.startsWith('du')) {
    return starting([['today', 'Today'], ['tomorrow', 'Tomorrow'], ['mon', 'Monday'], ['fri', 'Friday'], ['1w', 'In a week']].map(([v, label]) => ({ insert: `due:${v}`, label })))
  }
  if (lower.startsWith('in:')) return starting(BLOCKS.map(b => ({ insert: `in:${b}`, label: BLOCK_LABEL[b] })))
  if (lower.startsWith('ever') && 'every:'.startsWith(lower.slice(0, 6))) return lower.includes(':') || lower === 'every' ? starting([['day', 'Every day'], ['week', 'Every week'], ['2w', 'Every 2 weeks'], ['month', 'Every month']].map(([v, label]) => ({ insert: `every:${v}`, label }))) : []
  return []
}
