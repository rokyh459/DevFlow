import { cleanUrl } from '../bug/report'
import { groupCalls, time, totalsOf, type Call, type CallGroup } from './calls'
import { markOf } from './patterns'

/** From a page, into Markdown: its backticks, bars and new lines can't end the code or the table it is in. */
const code = (text: string) => `\`${text.replace(/[`\r\n]/g, ' ')}\``
const cell = (text: string) => code(text).replace(/\|/g, '\\|')
const LISTED = 10, ROWS = 50

const one = (g: CallGroup) => {
  const mark = markOf(g.calls)
  const facts = [
    g.count > 1 && `${g.count} calls`, g.failed && `${g.failed} failed`, mark ? mark.toLowerCase() : g.repeated && `${g.repeated} repeated`, g.ms !== null && `${time(g.ms)}${g.count > 1 ? ' on average' : ''}`,
  ]
  return `${code(g.note ? `${g.label} (${g.note})` : g.label)}: ${facts.filter(Boolean).join(', ') || '1 call'}`
}

/** What a task or a note about these says: enough to work from without the page. */
export function callsText(groups: readonly CallGroup[], page: string): string {
  const list = groups.length > 1 ? groups.map(g => `- [ ] ${one(g)}`).join('\n') : one(groups[0])
  const seen = new Map<string, number>()
  for (const c of groups.flatMap(g => g.calls)) {
    const line = `${c.method ?? ''} ${c.url}`.trim() + (c.error ? ` failed: ${c.error}` : c.status !== null ? ` answered ${c.status}` : '')
    seen.set(line, (seen.get(line) ?? 0) + 1)
  }
  const lines = [...seen].sort((a, b) => b[1] - a[1]), more = lines.length - LISTED
  const calls = lines.slice(0, LISTED).map(([line, n]) => `- ${code(line)}${n > 1 ? ` ${n} times` : ''}`)
  return [`Page: <${cleanUrl(page)}>`, list, `### Requests\n\n${calls.join('\n')}${more > 0 ? `\n- and ${more} more` : ''}`].join('\n\n')
}

const size = (n: number | null) => (n === null ? '—' : n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)
const table = (heads: string[], rows: string[][]) => [heads, heads.map((_, i) => (i ? '---:' : '---')), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n')

/** A doc about all of them, for a project or a client. */
export function reportText(calls: readonly Call[], { page, on }: { page: string; /** The day, as it is written there. */ on: string }): string {
  const all = totalsOf(calls), domains = groupCalls(calls, 'domain', 'count'), points = groupCalls(calls, 'endpoint', 'count')
  const facts = (g: CallGroup) => [String(g.count), String(g.failed), time(g.ms), size(g.size)]
  const look = points.filter(g => g.failed || markOf(g.calls))
  const name = (g: CallGroup) => cell(domains.length > 1 ? `${g.label} (${g.note})` : g.label)
  return [
    `Page: <${cleanUrl(page)}>  \nSeen: ${on}`,
    table(['Requests', 'Failed', 'Repeated', 'Average', 'Size'], [[String(all.count), String(all.failed), String(all.repeated), time(all.ms), size(all.size)]]),
    look.length > 0 && `## Worth a look\n\n${look.slice(0, ROWS).map(g => `- ${one(g)}`).join('\n')}`,
    `## Domains\n\n${table(['Domain', 'Calls', 'Failed', 'Average', 'Size'], domains.map(g => [cell(g.label), ...facts(g)]))}`,
    `## Endpoints\n\n${table(['Endpoint', 'Calls', 'Failed', 'Average', 'Size'], points.slice(0, ROWS).map(g => [name(g), ...facts(g)]))}`,
    points.length > ROWS && `And ${points.length - ROWS} more.`,
  ].filter(Boolean).join('\n\n')
}
