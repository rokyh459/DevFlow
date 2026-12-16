import type { PlanPhase } from '../model/plan'
import { isClosed, taskKey } from '../model/plan'
import type { Doc, Project, Status, Task } from '../model/schemas'
import { statusName } from '../model/status'
import { renderDiagram } from './diagram'
import { escapeHtml as esc } from './format'

/** What the live blocks show. */
export interface LiveData { project: Project | null; plan: PlanPhase[]; tasks: Task[]; files: Map<string, { doc: Doc; data: string }>; statuses?: Status[] }

const STATE_LABEL = { done: 'Done', active: 'In progress', upcoming: 'Upcoming', late: 'Late' } as const
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
const bar = (percent: number) => `<span class="bar"><span style="width:${percent}%"></span></span>`

export const diagramHtml = (source: string, title?: string) => {
  const svg = renderDiagram(source)
  return `<figure class="diagram">${svg ?? `<pre><code>${esc(source)}</code></pre>`}${title ? `<figcaption>${esc(title)}</figcaption>` : ''}</figure>`
}

/** ::roadmap: the project's phases and milestones with their progress, as they are now. */
export function roadmapHtml({ plan }: LiveData) {
  if (!plan.length) return '<p class="empty">The roadmap is still empty.</p>'
  return `<div class="roadmap">${plan.map(p => `<section><h3>${esc(p.phase?.title ?? 'Other milestones')}<span class="num">${p.progress.percent}%</span></h3>${p.phase?.goal ? `<p>${esc(p.phase.goal)}</p>` : ''}<ul>${
    p.milestones.map(m => `<li class="${m.state}"><span class="dot" aria-hidden="true"></span><div><strong>${esc(m.milestone.title)}</strong>${m.milestone.finishLine ? `<p>${esc(m.milestone.finishLine)}</p>` : ''}</div><span class="when">${STATE_LABEL[m.state]}${m.milestone.targetDate ? ` · ${day(m.milestone.targetDate)}` : ''}</span>${bar(m.progress.percent)}<span class="num">${m.progress.done}/${m.progress.total}</span></li>`).join('')
  }</ul></section>`).join('')}</div>`
}

/** ::tasks: the project's top-level tasks, open ones unless show="all". */
export function taskTableHtml({ tasks, project, statuses }: LiveData, a: Record<string, string>) {
  const rows = tasks.filter(t => !t.deletedAt && !t.parentId && (!a.milestone || t.milestoneId === a.milestone) && (a.show === 'all' || !isClosed(t)))
    .sort((x, y) => (x.number ?? 0) - (y.number ?? 0))
  if (!rows.length) return `<p class="empty">${a.show === 'all' ? 'No tasks yet.' : 'No open tasks.'}</p>`
  return `<table><thead><tr><th>Task</th><th>Status</th><th>Size</th></tr></thead><tbody>${
    rows.map(t => `<tr><td><span class="key">${taskKey(t, project)}</span> ${esc(t.title)}</td><td>${esc(statusName(t, statuses ?? []))}</td><td>${t.size ?? '—'}</td></tr>`).join('')
  }</tbody></table>`
}

/** One file that looks the same anywhere, with no links to DevFlow: the reader's styles, fonts and script inline. */
export const standalone = (title: string, reader: string, head: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${head}
</head>
<body style="margin:0;background:var(--bg)">
${reader}
</body>
</html>
`
