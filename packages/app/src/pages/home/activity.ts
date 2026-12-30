import type { Activity } from '@devflow/core/model/schemas'

/** What the activity card shows: what it was about first, what happened under it. The same change several times in a row is one line. */
export interface ActivityLine { entry: Activity; titles: string[]; what: string; count: number }

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "Added task “Ship it”" → "Ship it", "Added task". A summary that names nothing, or two things, stays whole. */
function split(summary: string): { title: string | null; what: string } {
  const m = /^([^“”]*?) ?“([^“”]+)”:? ?([^“”]*)$/.exec(summary)
  if (!m) return { title: null, what: summary }
  // "Planned “Relay”: added 2 tasks" says all of it after the name.
  return { title: m[2], what: summary.includes('”: ') ? upper(m[3]) : upper([m[1], m[3]].filter(Boolean).join(' ')) }
}

export function activityLines(entries: Activity[], limit: number): ActivityLine[] {
  const lines: ActivityLine[] = []
  for (const entry of entries) {
    const { title, what } = split(entry.summary)
    const last = lines[lines.length - 1]
    if (last && title && last.titles.length && last.what === what && last.entry.action === entry.action && last.entry.via === entry.via
      && last.entry.actor === entry.actor && last.entry.projectId === entry.projectId) {
      last.count++
      if (!last.titles.includes(title)) last.titles.push(title)
      continue
    }
    if (lines.length === limit) break
    lines.push({ entry, titles: title ? [title] : [], what, count: 1 })
  }
  return lines
}

/** "Added task", three times → "Added 3 tasks"; anything else says how often. */
export const whatOf = ({ what, count }: Pick<ActivityLine, 'what' | 'count'>) =>
  count === 1 ? what : /^\w+ (task|milestone|phase|note|doc|snippet|project)$/.test(what) ? what.replace(' ', ` ${count} `) + 's' : `${what} · ${count} times`
