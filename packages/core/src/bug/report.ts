/** What was collected about a bug on a web page, until the person makes a task of it or drops it. Only in memory: chrome.storage.session. */
export const REPORT_KEY = 'devflow_bug'
export interface Problem { kind: 'error' | 'console' | 'request' | 'resource'; text: string; /** Where: a file and line, or a stack's first line. */ at?: string; count: number }
export interface BugReport {
  id: string; at: string; url: string; title: string; tabId: number | null; windowId: number | null
  shot: string | null
  page: { width: number; height: number; scale: number; language: string } | null
  agent: string
  /** null: nothing was recorded. */
  problems: Problem[] | null
  recording: boolean
}

export const MAX_PROBLEMS = 100
/** React’s hydration errors say which element differs only after a thousand characters. */
const MAX_LINE = 6000
const KINDS: readonly string[] = ['error', 'console', 'request', 'resource']
const SECRET = /pass|pwd|token|secret|key|auth|sig|session|code|otp|jwt|credential/i
/** An address without what signs somebody in: the values of such parameters, a name and password, and what is after the #. */
export function cleanUrl(raw: string): string {
  try {
    const u = new URL(raw)
    if (u.username || u.password) { u.username = ''; u.password = '' }
    for (const k of [...new Set(u.searchParams.keys())]) if (SECRET.test(k)) u.searchParams.set(k, '…')
    // “#/orders/7” says where it was; “#access_token=…” signs somebody in.
    if (/=/.test(u.hash) && SECRET.test(u.hash)) u.hash = ''
    return u.href.replace(/%E2%80%A6/g, '…')
  } catch { return raw }
}
const URLS = /\bhttps?:\/\/[^\s"'<>)\]]+/g
/** One in a text may end in the line and column it points at: “app.js?v=1:20:5”. */
const cleanPlace = (raw: string) => { const [, url, place] = /^(.*?)((?::\d+){0,2})$/.exec(raw)!; return /^https?:\/\/[^/]*$/.test(url) ? cleanUrl(raw) : cleanUrl(url) + place }
/** The page sent this, so nothing in it is taken for granted. */
export function problemOf(raw: unknown): Problem | null {
  const p = raw as Partial<Record<keyof Problem, unknown>> | null
  if (!p || !KINDS.includes(String(p.kind)) || typeof p.text !== 'string' || !p.text.trim()) return null
  const line = (t: string) => t.slice(0, MAX_LINE * 2).replace(URLS, cleanPlace).slice(0, MAX_LINE)
  return { kind: p.kind as Problem['kind'], text: line(p.text.trim()), ...(typeof p.at === 'string' && p.at ? { at: line(p.at) } : {}), count: 1 }
}
/** The same one again is counted, not listed. */
export function addProblem(list: Problem[], p: Problem): Problem[] {
  const i = list.findIndex(x => x.kind === p.kind && x.text === p.text && x.at === p.at)
  if (i >= 0) return list.map((x, n) => (n === i ? { ...x, count: x.count + 1 } : x))
  return list.length < MAX_PROBLEMS ? [...list, p] : list
}

/** “Chrome 143 on Linux”, from a user agent. */
export function browserName(agent: string): string {
  const [, name, version] = /(Edg|OPR|Vivaldi|Firefox|Chrome)\/(\d+)/.exec(agent.replace(/Chrome\/(\S+)(.*(?:Edg|OPR|Vivaldi)\/)/, '$2')) ?? []
  const on = /Windows/.test(agent) ? 'Windows' : /CrOS/.test(agent) ? 'ChromeOS' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  return [name ? `${{ Edg: 'Edge', OPR: 'Opera' }[name] ?? name} ${version}` : 'An unknown browser', on && `on ${on}`].filter(Boolean).join(' ')
}

/** Backticks in the text can't end the block it is in. */
const block = (text: string) => { const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1))); return `${fence}text\n${text}\n${fence}` }
const HEAD: Record<Problem['kind'], string> = { error: 'Error', console: 'Console', request: 'Request', resource: 'File' }
export const problemLine = (p: Problem) => `${p.kind === 'error' && /^\w*Error\b/.test(p.text) ? '' : `${HEAD[p.kind]}: `}${p.text}${p.at ? `\n    ${p.at}` : ''}${p.count > 1 ? ` (${p.count} times)` : ''}`

/** The task's description. `shot`: the id of the attached screenshot. */
export function bugText(r: Pick<BugReport, 'url' | 'page' | 'agent' | 'at'>, { what, problems, shot }: { what: string; problems: Problem[]; shot?: string | null }): string {
  const facts = [`- Page: <${cleanUrl(r.url)}>`, `- Browser: ${browserName(r.agent)}`, ...(r.page ? [`- Window: ${r.page.width} × ${r.page.height}${r.page.scale !== 1 ? `, at ${Math.round(r.page.scale * 100)}%` : ''}`] : []), `- Seen: ${new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`]
  return [what.trim(), shot && `![Screenshot](file:${shot})`, facts.join('\n'), problems.length > 0 && `### What went wrong in the page\n\n${block(problems.map(problemLine).join('\n'))}`].filter(Boolean).join('\n\n')
}
