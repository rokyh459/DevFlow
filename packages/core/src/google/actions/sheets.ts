import { z } from 'zod'
import { db } from '../../database/db'
import { ActionError } from '../../actions/registry'
import * as api from '../api'
import { exportRows } from '../links'
import { isLive } from '../../model/plan'
import { define } from './define'

define({
  name: 'sheets.export', service: 'docs', title: 'Export a project to Google Sheets',
  description: 'Write a project’s tasks and milestones into a Google Sheet (made the first time, then the same one is filled again). One way: changes in the Sheet don’t come back.',
  input: z.object({ projectId: z.string() }).strict(),
  async preview(i) { const { project, there, rows } = await exportOf(i.projectId); return { title: there ? `Fill “${there.name}” again with ${project.name}’s plan` : `Make a Google Sheet of ${project.name}’s plan`, details: [{ label: 'Tasks', text: table(rows.tasks), code: true }] } },
  async run(i) {
    const { project, there, rows } = await exportOf(i.projectId)
    const s = await api.sheetFill(there?.id ?? null, `${project.name} (from DevFlow)`, [{ title: 'Tasks', rows: rows.tasks }, { title: 'Milestones', rows: rows.milestones }],
      `From DevFlow, ${new Date().toLocaleString()}. Exported again, this is filled anew: changes made here don’t go back to DevFlow.`)
    if (!there) await api.driveMark('docs', s.id, { devflowExport: project.id })
    return { result: { spreadsheetId: s.id, url: s.url, tasks: rows.tasks.length - 1 }, summary: `Exported ${project.name} to Google Sheets` }
  },
})
async function exportOf(projectId: string) {
  const project = await db.projects.get(projectId)
  if (!project || !isLive(project)) throw new ActionError(`There is no project ${projectId}.`, 'not_found')
  const [tasks, milestones, phases, statuses, there] = await Promise.all([
    db.tasks.where('projectId').equals(projectId).toArray(), db.milestones.where('projectId').equals(projectId).toArray(), db.phases.where('projectId').equals(projectId).toArray(),
    db.statuses.toArray(), api.driveFindMarked('docs', 'devflowExport', projectId).then(f => f[0]),
  ])
  return { project, there, rows: exportRows(project, tasks, milestones, phases.filter(isLive), statuses.filter(isLive)) }
}
const rows = z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
const table = (r: unknown[][]) => r.slice(0, 12).map(x => x.map(v => v ?? '').join(' | ')).join('\n') + (r.length > 12 ? `\n… ${r.length - 12} more rows` : '')
define({
  name: 'sheets.create', service: 'docs', title: 'Make a Google Sheet',
  description: 'Make a Google Sheet, optionally with rows starting at A1.',
  input: z.object({ title: z.string().trim().min(1), rows: rows.optional() }).strict(),
  preview: i => ({ title: `Make the Google Sheet “${i.title}”`, details: i.rows?.length ? [{ label: 'Rows', text: table(i.rows), code: true }] : [] }),
  async run(i) { const s = await api.sheetCreate(i.title, i.rows); return { result: { spreadsheetId: s.id, url: s.url }, summary: `Made the Google Sheet “${i.title}”` } },
})
define({
  name: 'sheets.write', service: 'docs', title: 'Write cells in a Google Sheet', minor: true,
  description: 'Write rows into a range (e.g. Sheet1!A1) of a Google Sheet, replacing what is there. With append:true they are added at the end. For an Excel file (.xlsx) use excel.write.',
  input: z.object({ spreadsheetId: z.string(), range: z.string(), rows, append: z.boolean().default(false) }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.spreadsheetId); return { title: `${i.append ? 'Add rows to' : 'Write'} ${i.range} in “${f.name}”`, details: [{ label: 'Rows', text: table(i.rows), code: true }] } },
  async run(i) {
    await (i.append ? api.sheetAppend : api.sheetWrite)(i.spreadsheetId, i.range, i.rows)
    return { result: { spreadsheetId: i.spreadsheetId, rows: i.rows.length }, summary: `${i.append ? 'Added' : 'Wrote'} ${i.rows.length} row${i.rows.length === 1 ? '' : 's'} in a Google Sheet` }
  },
})

define({
  name: 'excel.write', service: 'docs', title: 'Write cells in an Excel file',
  description: 'Write cells in an Excel file (.xlsx) in Drive: each write puts rows from the first cell of its range on (e.g. \'17 Dec\'!B13). Cells that aren’t next to each other go in writes of their own, in one change. Only those cells change; looks, dropdowns and charts stay. null empties a cell, text starting with = is a formula, and 2026-12-17 becomes a date where the cell shows dates. Find the cells with sheets_read (find) first: in a merged block only the first cell can be written. The answer says what each cell holds now. Always asks.',
  input: z.object({ fileId: z.string(), writes: z.array(z.object({ range: z.string(), rows: rows.min(1) }).strict()).min(1).max(50) }).strict(),
  always: () => true,
  async preview(i) {
    const { file, changes } = await api.excelTry(i.fileId, i.writes)
    if (!changes.length) throw new ActionError('Those cells already say that.')
    return {
      title: `Write ${cellsOf(changes)} in “${file.name}”`,
      details: [
        { label: 'Cells', text: changes.slice(0, 60).map(c => `${new Set(changes.map(x => x.sheet)).size > 1 ? `${c.sheet}!` : ''}${c.cell}: ${c.before || '(empty)'} → ${c.after || '(empty)'}`).join('\n') + (changes.length > 60 ? `\n… ${changes.length - 60} more` : ''), code: true },
        { label: 'If others have it open', text: 'The file is saved as a new version. What somebody is typing in it at that moment can be lost. Google keeps the earlier version.' },
      ],
    }
  },
  async run(i) {
    const { file, changes } = await api.excelWrite(i.fileId, i.writes)
    return { result: { fileId: i.fileId, now: Object.fromEntries(changes.slice(0, 100).map(c => [`${c.sheet}!${c.cell}`, c.after.length > 200 ? `${c.after.slice(0, 200)}…` : c.after])), ...(changes.length > 100 ? { more: changes.length - 100 } : {}) }, summary: changes.length ? `Wrote ${cellsOf(changes)} in “${file.name}”` : `“${file.name}” already said that` }
  },
})

const cellsOf = (c: api.ExcelChange[]) => { const on = [...new Set(c.map(x => x.sheet))]; return `${c.length} cell${c.length === 1 ? '' : 's'} on ${on.length === 1 ? `“${on[0]}”` : `${on.length} sheets`}` }
