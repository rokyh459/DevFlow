import type { PlanPhase } from '../model/plan'
import { isClosed, taskKey } from '../model/plan'
import type { Doc, Project, Task } from '../model/schemas'
import { renderDiagram } from './diagram'
import { escapeHtml as esc, isElement, parseDoc, safeHref, type Element, type Node } from './format'

/** What the live blocks show. */
export interface LiveData { project: Project; plan: PlanPhase[]; tasks: Task[]; files: Map<string, { doc: Doc; data: string }> }

const STATE_LABEL = { done: 'Done', active: 'In progress', upcoming: 'Upcoming', late: 'Late' } as const
const VERDICT = { chosen: 'Chosen', rejected: 'Rejected', open: 'Open' } as const
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
const bar = (percent: number) => `<span class="bar"><span style="width:${percent}%"></span></span>`
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

export const diagramHtml = (source: string, title?: string) => {
  const svg = renderDiagram(source)
  return `<figure class="diagram">${svg ?? `<pre><code>${esc(source)}</code></pre>`}${title ? `<figcaption>${esc(title)}</figcaption>` : ''}</figure>`
}

/**
 * A checked doc as HTML. Everything is written out from the parsed tree with its text escaped, so nothing the
 * format doesn't know can get through, whatever the source says.
 */
export function renderNodes(nodes: Node[], live: LiveData | null): string {
  const inner = (e: Element) => e.children.map(render).join('')
  const render = (n: Node): string => {
    if (!isElement(n)) return esc(n)
    const a = n.attrs
    switch (n.tag) {
      case 'df-hero': return `<header class="hero">${a.status || a.date ? `<p class="hero-meta">${a.status ? `<span class="tag">${esc(a.status)}</span>` : ''}${a.date ? `<span>${esc(a.date)}</span>` : ''}</p>` : ''}<h1>${esc(a.title ?? '')}</h1>${a.subtitle ? `<p class="subtitle">${esc(a.subtitle)}</p>` : ''}</header>`
      case 'df-summary': return `<div class="summary">${inner(n)}</div>`
      case 'df-section': return `<section><h2 id="${esc(slug(a.title ?? ''))}">${esc(a.title ?? '')}</h2>${inner(n)}</section>`
      case 'df-callout': return `<aside class="callout ${esc(a.kind || 'info')}">${a.title ? `<strong class="callout-title">${esc(a.title)}</strong>` : ''}${inner(n)}</aside>`
      case 'df-stats': return `<dl class="stats">${inner(n)}</dl>`
      case 'df-stat': return `<div><dt>${esc(a.label ?? '')}</dt><dd>${esc(a.value ?? '')}</dd>${a.note ? `<dd class="note">${esc(a.note)}</dd>` : ''}</div>`
      case 'df-timeline': return `<ol class="timeline">${inner(n)}</ol>`
      case 'df-event': return `<li class="${esc(a.state || 'upcoming')}">${a.date ? `<time>${esc(a.date)}</time>` : ''}<strong>${esc(a.title ?? '')}</strong>${inner(n)}</li>`
      case 'df-steps': return `<ol class="steps">${inner(n)}</ol>`
      case 'df-step': return `<li><strong>${esc(a.title ?? '')}</strong>${inner(n)}</li>`
      case 'df-compare': return `<div class="compare">${inner(n)}</div>`
      case 'df-option': return `<article class="${esc(a.verdict ?? '')}"><h3>${esc(a.title ?? '')}${a.verdict ? `<span class="tag">${VERDICT[a.verdict as 'open']}</span>` : ''}</h3>${inner(n)}</article>`
      case 'df-checklist': return `<ul class="checklist">${inner(n)}</ul>`
      case 'df-item': { const done = 'done' in a && a.done !== 'false'; return `<li class="${done ? 'done' : ''}"><span class="box" aria-label="${done ? 'Done' : 'Not done'}">${done ? '✓' : ''}</span><div>${inner(n)}</div></li>` }
      case 'df-diagram': return diagramHtml(n.children.join(''), a.title)
      case 'df-code': return `<figure class="code">${a.title || a.lang ? `<figcaption>${esc(a.title ?? a.lang)}</figcaption>` : ''}<pre><code>${esc(n.children.join(''))}</code></pre></figure>`
      case 'df-figure': return figure(a.file ?? '', a.caption, live)
      case 'df-roadmap': return live ? roadmap(live) : ''
      case 'df-tasks': return live ? taskTable(live, a) : ''
      case 'a': return safeHref(a.href ?? '') ? `<a href="${esc(a.href)}"${a.href.startsWith('#') ? '' : ' target="_blank" rel="noreferrer noopener"'}>${inner(n)}</a>` : inner(n)
      case 'table': return `<div class="table"><table>${inner(n)}</table></div>`
      case 'th': case 'td': return `<${n.tag}${a.align ? ` class="${esc(a.align)}"` : ''}>${inner(n)}</${n.tag}>`
      case 'br': case 'hr': return `<${n.tag}>`
      default: return `<${n.tag}>${inner(n)}</${n.tag}>`
    }
  }
  return nodes.map(render).join('\n')
}

function figure(id: string, caption: string | undefined, live: LiveData | null) {
  const file = live?.files.get(id)
  const label = caption ? `<figcaption>${esc(caption)}</figcaption>` : ''
  if (!file?.doc.file) return `<figure class="missing">The attached file ${esc(id)} isn’t here any more.${label}</figure>`
  // SVG can carry scripts; as an <img> it never runs them.
  return /^image\/(png|jpeg|gif|webp|avif|svg\+xml)$/.test(file.doc.file.mime)
    ? `<figure class="image"><img src="data:${file.doc.file.mime};base64,${file.data}" alt="${esc(caption ?? file.doc.title)}">${label}</figure>`
    : `<figure class="missing">${esc(file.doc.title)}${label}</figure>`
}

function roadmap({ plan }: LiveData) {
  if (!plan.length) return '<p class="empty">The roadmap is still empty.</p>'
  return `<div class="roadmap">${plan.map(p => `<section><h3>${esc(p.phase?.title ?? 'Other milestones')}<span class="num">${p.progress.percent}%</span></h3>${p.phase?.goal ? `<p>${esc(p.phase.goal)}</p>` : ''}<ul>${
    p.milestones.map(m => `<li class="${m.state}"><span class="dot" aria-hidden="true"></span><div><strong>${esc(m.milestone.title)}</strong>${m.milestone.finishLine ? `<p>${esc(m.milestone.finishLine)}</p>` : ''}</div><span class="when">${STATE_LABEL[m.state]}${m.milestone.targetDate ? ` · ${day(m.milestone.targetDate)}` : ''}</span>${bar(m.progress.percent)}<span class="num">${m.progress.done}/${m.progress.total}</span></li>`).join('')
  }</ul></section>`).join('')}</div>`
}

function taskTable({ tasks, project }: LiveData, a: Record<string, string>) {
  const rows = tasks.filter(t => !t.deletedAt && !t.parentId && (!a.milestone || t.milestoneId === a.milestone) && (a.show === 'all' || !isClosed(t)))
    .sort((x, y) => (x.number ?? 0) - (y.number ?? 0))
  if (!rows.length) return `<p class="empty">${a.show === 'all' ? 'No tasks yet.' : 'No open tasks.'}</p>`
  return `<div class="table"><table><thead><tr><th>Task</th><th>Status</th><th>Size</th></tr></thead><tbody>${
    rows.map(t => `<tr><td><span class="key">${taskKey(t, project)}</span> ${esc(t.title)}</td><td>${t.status}</td><td>${t.size ?? '—'}</td></tr>`).join('')
  }</tbody></table></div>`
}

export const renderHtmlDoc = (source: string, live: LiveData | null) => renderNodes(parseDoc(source).nodes, live)

/** One file that looks the same anywhere, with no links to DevFlow. */
export const standalone = (title: string, body: string, css: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${css}</style>
</head>
<body><main class="doc">
${body}
</main></body>
</html>
`
