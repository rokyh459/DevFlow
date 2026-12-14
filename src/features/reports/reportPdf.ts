import type { Report, ProjectSection } from './reportData'
import { dayOf } from './reportData'
import type { Task } from '../../core/model/schemas'

/**
 * Turns a Report into a print-ready A4 document and opens the browser's print dialog for it, where
 * "Save as PDF" writes the file. Printing (rather than a PDF library) keeps real, selectable text,
 * every script and emoji in task titles, and sharp output at any zoom.
 */

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function hours(ms: number) {
  const m = Math.round(ms / 60_000)
  if (!m) return '0m'
  const h = Math.floor(m / 60)
  return h ? `${h}h${m % 60 ? ` ${pad2(m % 60)}m` : ''}` : `${m}m`
}
const pad2 = (n: number) => String(n).padStart(2, '0')
const short = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const weekday = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })

function delta(now: number, before: number, than: string, unit: (n: number) => string = String) {
  if (now === before) return `<span class="flat">Same as ${than}</span>`
  const up = now > before
  return `<span class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${unit(Math.abs(now - before))}</span> vs previous period`
}

function summary(r: Report, kind: string) {
  const t = r.totals
  if (!t.completed && !t.ms && !t.bugsFixed) return `No tracked work or completed tasks were recorded this ${kind}.`
  const lead = r.projects.filter(p => p.id)[0]
  const parts = [
    `This ${kind}, ${t.completed} task${t.completed === 1 ? ' was' : 's were'} completed`,
    t.projects ? ` across ${t.projects} project${t.projects === 1 ? '' : 's'}` : '',
    t.ms ? `, with ${hours(t.ms)} of tracked time over ${t.activeDays} active day${t.activeDays === 1 ? '' : 's'}` : '',
    '.',
    t.bugsFixed ? ` ${t.bugsFixed} bug${t.bugsFixed === 1 ? ' was' : 's were'} resolved.` : '',
    lead && (lead.ms || lead.completed.length) ? ` Most effort went to <strong>${esc(lead.name)}</strong>${lead.ms && t.ms ? ` (${Math.round((lead.ms / t.ms) * 100)}% of tracked time)` : ''}.` : '',
  ]
  return parts.join('')
}

const taskRow = (t: Task, key: (id: string) => string, right: string) =>
  `<tr><td class="key">${esc(key(t.id))}</td><td>${esc(t.title)}</td><td class="pri p-${esc(t.priority.toLowerCase())}">${esc(t.priority)}</td><td class="num">${right}</td></tr>`

function projectBlock(p: ProjectSection, key: (id: string) => string, total: number) {
  const meta = [p.status, p.ms ? `${hours(p.ms)} tracked${total ? ` · ${Math.round((p.ms / total) * 100)}%` : ''}` : null, `${p.completed.length} completed`].filter(Boolean).join(' · ')
  const list = (title: string, rows: string) => `<h4>${title}</h4><table class="list"><tbody>${rows}</tbody></table>`
  return `<section class="project">
    <header><span class="dot" style="background:${esc(p.color ?? '#3b5bdb')}"></span><h3>${esc(p.name)}</h3><span class="meta">${esc(meta)}</span></header>
    ${p.completed.length ? list('Completed', p.completed.map(t => taskRow(t, key, short(dayOf(t.completedAt!)))).join('')) : ''}
    ${p.inProgress.length ? list('In progress', p.inProgress.map(t => taskRow(t, key, esc(t.status))).join('')) : ''}
    ${p.bugsFixed.length ? list('Bugs resolved', p.bugsFixed.map(b => `<tr><td class="key">${esc(key(b.id))}</td><td>${esc(b.title)}</td><td class="pri">${esc(b.severity)}</td><td class="num">${esc(b.status)}</td></tr>`).join('')) : ''}
    ${p.bugsReported.length ? list('Bugs reported, still open', p.bugsReported.map(b => `<tr><td class="key">${esc(key(b.id))}</td><td>${esc(b.title)}</td><td class="pri">${esc(b.severity)}</td><td class="num">${esc(b.status)}</td></tr>`).join('')) : ''}
    ${!p.completed.length && !p.inProgress.length && !p.bugsFixed.length && !p.bugsReported.length ? '<p class="muted">Time tracked without linked tasks.</p>' : ''}
  </section>`
}

export function renderReportHtml(r: Report, opts: { workspace: string; author?: string | null; key: (id: string) => string }) {
  const kind = r.period.kind === 'week' ? 'week' : 'month'
  const title = `${kind === 'week' ? 'Weekly' : 'Monthly'} Work Report`
  const t = r.totals
  const generated = new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const maxDay = Math.max(1, ...r.days.map(d => d.ms))
  const timed = r.projects.filter(p => p.ms > 0)
  const daysShown = kind === 'week' ? r.days : r.days.filter(d => d.ms || d.completed)

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(`${opts.workspace} ${title} ${r.period.slug}`)}</title><style>
@page { size: A4; margin: 16mm 15mm 18mm;
  @bottom-left { content: "${esc(opts.workspace).replace(/"/g, '')} · ${title} · ${esc(r.period.slug)}"; font: 8pt system-ui, sans-serif; color: #868e96; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt system-ui, sans-serif; color: #868e96; } }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: 9.5pt/1.45 "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif; color: #1f2328; }
h1, h2, h3, h4 { margin: 0; line-height: 1.2; }
.masthead { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 10pt; border-bottom: 2pt solid #1f2328; }
.eyebrow { font-size: 8pt; letter-spacing: .12em; text-transform: uppercase; color: #3b5bdb; font-weight: 600; }
h1 { font-size: 22pt; font-weight: 700; margin-top: 3pt; letter-spacing: -.01em; }
.period { font-size: 11pt; color: #495057; margin-top: 3pt; }
.who { text-align: right; font-size: 8.5pt; color: #495057; }
.who strong { display: block; font-size: 10.5pt; color: #1f2328; }
h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: .06em; color: #1f2328; margin: 18pt 0 8pt; padding-bottom: 4pt; border-bottom: .75pt solid #dee2e6; break-after: avoid; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8pt; margin-top: 14pt; }
.kpi { border: .75pt solid #dee2e6; border-radius: 4pt; padding: 8pt 10pt; }
.kpi .label { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .06em; color: #868e96; }
.kpi .value { font-size: 18pt; font-weight: 700; margin: 2pt 0 1pt; font-variant-numeric: tabular-nums; }
.kpi .ctx { font-size: 7.5pt; color: #868e96; }
.up { color: #2b8a3e; font-weight: 600; } .down { color: #c92a2a; font-weight: 600; } .flat { color: #868e96; }
.lead { font-size: 10.5pt; color: #343a40; margin: 12pt 0 0; padding: 9pt 12pt; background: #f4f6fb; border-left: 3pt solid #3b5bdb; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .05em; color: #868e96; font-weight: 600; padding: 4pt 6pt; border-bottom: .75pt solid #ced4da; }
td { padding: 4pt 6pt; border-bottom: .5pt solid #eceff2; vertical-align: top; }
tr { break-inside: avoid; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.bar { height: 6pt; background: #edf0f7; border-radius: 3pt; overflow: hidden; min-width: 80pt; }
.bar span { display: block; height: 100%; background: #3b5bdb; border-radius: 3pt; }
.project { margin-top: 12pt; break-inside: auto; }
.project header { display: flex; align-items: baseline; gap: 6pt; padding-bottom: 4pt; break-after: avoid; }
.project h3 { font-size: 11.5pt; }
.dot { width: 7pt; height: 7pt; border-radius: 50%; display: inline-block; flex: none; }
.meta { margin-left: auto; font-size: 8pt; color: #868e96; }
h4 { font-size: 8pt; color: #495057; text-transform: uppercase; letter-spacing: .05em; margin: 7pt 0 2pt; break-after: avoid; }
.list td { border-bottom: .5pt solid #f1f3f5; }
.key { width: 52pt; color: #868e96; font: 8pt ui-monospace, "Cascadia Mono", Consolas, monospace; white-space: nowrap; padding-top: 5pt; }
.pri { width: 56pt; font-size: 8pt; color: #868e96; white-space: nowrap; padding-top: 5pt; }
.p-critical, .p-urgent { color: #c92a2a; font-weight: 600; } .p-high { color: #d9480f; }
.list .num { width: 70pt; font-size: 8.5pt; color: #495057; }
.muted { color: #868e96; margin: 4pt 0; }
.cols { display: grid; gap: 4pt; }
.weekend td { color: #adb5bd; }
.empty { color: #868e96; font-style: italic; }
footer.sign { margin-top: 22pt; font-size: 8pt; color: #868e96; border-top: .75pt solid #dee2e6; padding-top: 6pt; }
</style></head><body>
<header class="masthead">
  <div><div class="eyebrow">${esc(opts.workspace)}</div><h1>${title}</h1><div class="period">${esc(r.period.label)}</div></div>
  <div class="who">${opts.author ? `<strong>${esc(opts.author)}</strong>` : ''}Generated ${esc(generated)}</div>
</header>

<div class="kpis">
  <div class="kpi"><div class="label">Tasks completed</div><div class="value">${t.completed}</div><div class="ctx">${delta(t.completed, t.completedBefore, `last ${kind}`)}</div></div>
  <div class="kpi"><div class="label">Time tracked</div><div class="value">${hours(t.ms)}</div><div class="ctx">${delta(t.ms, t.msBefore, `last ${kind}`, hours)}</div></div>
  <div class="kpi"><div class="label">Projects</div><div class="value">${t.projects}</div><div class="ctx">${t.activeDays} active day${t.activeDays === 1 ? '' : 's'}</div></div>
  <div class="kpi"><div class="label">Bugs resolved</div><div class="value">${t.bugsFixed}</div><div class="ctx">${t.bugsReported} reported · ${t.created} tasks added</div></div>
</div>
<p class="lead">${summary(r, kind)}</p>

<h2>Time by project</h2>
${timed.length ? `<table><thead><tr><th>Project</th><th style="width:45%"></th><th class="num">Share</th><th class="num">Time</th></tr></thead><tbody>
${timed.map(p => `<tr><td><span class="dot" style="background:${esc(p.color ?? '#3b5bdb')}"></span> ${esc(p.name)}</td><td><div class="bar"><span style="width:${(p.ms / timed[0].ms) * 100}%;background:${esc(p.color ?? '#3b5bdb')}"></span></div></td><td class="num">${Math.round((p.ms / t.ms) * 100)}%</td><td class="num"><strong>${hours(p.ms)}</strong></td></tr>`).join('')}
<tr><td><strong>Total</strong></td><td></td><td class="num">100%</td><td class="num"><strong>${hours(t.ms)}</strong></td></tr></tbody></table>` : '<p class="empty">No time was tracked in this period.</p>'}

<h2>Work by project</h2>
${r.projects.length ? r.projects.map(p => projectBlock(p, opts.key, t.ms)).join('') : '<p class="empty">No project activity in this period.</p>'}

<h2>Daily activity</h2>
${daysShown.length ? `<table><thead><tr><th>Day</th><th>Date</th><th style="width:45%"></th><th class="num">Completed</th><th class="num">Time</th></tr></thead><tbody>
${daysShown.map(d => { const we = [0, 6].includes(new Date(`${d.day}T12:00:00`).getDay()); return `<tr class="${we && !d.ms && !d.completed ? 'weekend' : ''}"><td>${weekday(d.day)}</td><td>${short(d.day)}</td><td><div class="bar"><span style="width:${(d.ms / maxDay) * 100}%"></span></div></td><td class="num">${d.completed || '–'}</td><td class="num">${d.ms ? hours(d.ms) : '–'}</td></tr>` }).join('')}
</tbody></table>` : '<p class="empty">No activity recorded.</p>'}

${r.milestones.length ? `<h2>Milestones</h2><table><thead><tr><th>Milestone</th><th>Due</th><th class="num">Status</th></tr></thead><tbody>
${r.milestones.map(m => `<tr><td>${esc(m.title)}</td><td>${m.dueDate ? short(m.dueDate) : '–'}</td><td class="num">${esc(m.status)}</td></tr>`).join('')}</tbody></table>` : ''}

${r.overdue.length || r.upcoming.length ? `<h2>Looking ahead</h2><div class="cols">
  <div><h4>Overdue</h4>${r.overdue.length ? `<table class="list"><tbody>${r.overdue.slice(0, 15).map(x => taskRow(x, opts.key, short(x.dueDate!))).join('')}</tbody></table>` : '<p class="muted">Nothing overdue.</p>'}</div>
  <div><h4>Due next ${kind === 'week' ? 'week' : 'two weeks'}</h4>${r.upcoming.length ? `<table class="list"><tbody>${r.upcoming.slice(0, 15).map(x => taskRow(x, opts.key, short(x.dueDate!))).join('')}</tbody></table>` : '<p class="muted">Nothing due.</p>'}</div>
</div>` : ''}

<footer class="sign">Prepared with DevFlow from tracked tasks, bugs and time entries · ${esc(r.period.from)} to ${esc(r.days.at(-1)?.day ?? r.period.from)}</footer>
</body></html>`
}

/** Print the document from a hidden frame; the dialog's "Save as PDF" saves it, named after the <title>. */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    frame.srcdoc = html
    frame.onload = () => {
      const win = frame.contentWindow
      if (!win) { frame.remove(); reject(new Error('Could not prepare the report.')); return }
      // The file name Chrome suggests comes from the top document's title while printing.
      const prev = document.title
      document.title = win.document.title
      win.addEventListener('afterprint', () => { document.title = prev; setTimeout(() => frame.remove(), 500); resolve() }, { once: true })
      win.focus()
      win.print()
    }
    document.body.appendChild(frame)
  })
}
