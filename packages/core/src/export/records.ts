import { db } from '../database/db'
import { withKit } from '../docs/pageKit'
import { embeddedFiles, listedDocs } from '../docs/embedded'
import { getGoogle } from '../google/auth'
import { bytesOf } from '../google/files'
import { savedBytes, savedName, savedType, serviceFor } from '../google/save'
import { blockLabel } from '../model/dayBlock'
import { isClosed, isLive, progressOf, taskKey } from '../model/plan'
import type { Doc, Folder, Journal, Note, Project, Snippet, Task } from '../model/schemas'
import { Bundle, safeName, type OutFile } from './bundle'
import { tableFile, type TableFormat } from './table'
import { markdownOf, TEXT_TYPE, writeTexts, type TextFormat, type Written } from './texts'

/**
 * DevFlow's records as files a person can read anywhere: what is written as Markdown, Word, a web page or plain text, the
 * original for what was attached. In Markdown, what a text shows inside itself goes along in `files/` beside it, and the
 * text points there; Word and web pages carry it. One record gives one file, unless it brings such files.
 */

/* ── Texts and the files in them ── */

const SHOWN = /(\]\(\s*<?|\bsrc=["']?)file:([\w-]+)/g
const inLink = (path: string) => encodeURI(path).replace(/[()'#?]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export class Records extends Bundle {
  /** Where each shown file went, by folder and file. */
  private shown = new Map<string, string>()
  constructor(readonly as: TextFormat = 'md') { super() }

  /** Adds a text with the files it shows. A file that isn't there any more keeps its link as it was. */
  async text(dir: string, w: Written) { return this.texts(dir, w.name, [w]) }

  /** Several texts as one file. */
  async texts(dir: string, name: string, list: Written[]) {
    const to = new Map<string, string>(), as = this.as
    if (as !== 'html') for (const id of embeddedFiles(list)) {
      const key = `${dir}:${id}`
      if (!this.shown.has(key)) {
        const doc = await db.docs.get(id)
        // Word shows pictures itself and plain text has no place for one; anything else comes beside it.
        if (!doc?.file || doc.deletedAt || (as !== 'md' && doc.file.mime.startsWith('image/'))) continue
        this.shown.set(key, await this.attached(`${dir}files/`, doc))
      }
      to.set(id, this.shown.get(key)!.slice(dir.length))
    }
    const file = `${safeName(name).replace(/\.(md|docx|html|txt)$/i, '')}.${as}`
    const here = (w: Written) => ({ ...w, body: w.body.replace(SHOWN, (all, before: string, id: string) => (to.has(id) ? before + inLink(to.get(id)!) : all)) })
    return this.add(dir, file, () => (as === 'md' ? `${list.map(w => markdownOf(here(w))).join('\n\n---\n\n')}\n` : writeTexts(list, as, list.length > 1 ? name : undefined)), TEXT_TYPE[as])
  }

  async attached(dir: string, doc: Doc) {
    const file = doc.file!
    if (!file.linked) return this.add(dir, safeName(file.name), () => bytesOf(doc), file.mime, file.size)
    const there = { id: file.driveId!, name: file.name, mimeType: file.mime }, as = this.as
    return this.add(dir, safeName(savedName(there, as)), async () => savedBytes(serviceFor(file.mime, await getGoogle()), there, as), savedType(there, as))
  }

  async doc(dir: string, doc: Doc) {
    if (doc.format === 'file' && doc.file) return this.attached(dir, doc)
    // A web page is HTML already, as it was written.
    if (doc.format === 'page' && (this.as === 'md' || this.as === 'html')) return this.add(dir, `${safeName(doc.title)}.html`, () => withKit(doc.body), 'text/html')
    return this.text(dir, docText(doc))
  }
  note(dir: string, note: Note, about?: Task | null) { return this.text(dir, noteText(note, about)) }
  task(dir: string, task: Task, w: World) { return this.text(dir, taskText(task, w)) }
  snippet(dir: string, s: Snippet) { return this.add(dir, snippetName(s), () => s.body, 'text/plain') }
}

const docText = (d: Doc): Written => ({ name: d.title, title: d.title, description: d.description, body: d.body, page: d.format === 'page', projectId: d.projectId })
function noteText(note: Note, about?: Task | null): Written {
  const title = note.title || (note.kind === 'handoff' ? `Handoff ${about?.title ?? ''}`.trim() : plainLine(note.body))
  const name = note.kind === 'handoff' ? `${note.createdAt.slice(0, 10)} ${about ? `Handoff ${about.title}` : title}` : title
  return { name: shorten(name) || `Note ${note.createdAt.slice(0, 10)}`, title: note.title || undefined, body: note.body, projectId: note.projectId }
}
function snippetText(s: Snippet): Written {
  const fence = '`'.repeat(Math.max(3, ...[...s.body.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return { name: s.title, title: s.title, body: `${fence}${s.language}\n${s.body}\n${fence}`, projectId: s.projectId }
}

const plainLine = (body: string) => (body.split('\n').find(l => l.trim() && !/^\s*(?:!\[|:::?|```)/.test(l)) ?? '').replace(/^\s*(?:#+|>|[-*+]|\d+[.)])\s+(?:\[[ x]\]\s+)?/i, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '').trim()
const shorten = (s: string) => { const c = [...s]; return c.length <= 80 ? s : c.slice(0, 80).join('').replace(/\s+\S*$/, '') }

const EXT: Record<string, string> = { text: 'txt', bash: 'sh', shell: 'sh', css: 'css', go: 'go', html: 'html', java: 'java', javascript: 'js', json: 'json', kotlin: 'kt', markdown: 'md', php: 'php', python: 'py', ruby: 'rb', rust: 'rs', sql: 'sql', swift: 'swift', typescript: 'ts', yaml: 'yaml' }
/** A title that is a file's name already ("deploy.sh") stays as it is. */
export function snippetName(s: Pick<Snippet, 'title' | 'language'>) {
  const ext = EXT[s.language.toLowerCase()] ?? 'txt', name = safeName(s.title)
  return name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`
}

/* ── Tasks ── */

/** What the records refer to, read once for a download. */
interface World { projects: Map<string, Project>; tasks: Map<string, Task>; list: Task[]; notes: Note[]; milestones: Map<string, string>; statuses: Map<string, string> }
async function world(): Promise<World> {
  const [projects, tasks, notes, milestones, statuses] = await Promise.all([db.projects.toArray(), db.tasks.toArray(), db.notes.toArray(), db.milestones.toArray(), db.statuses.toArray()])
  const list = tasks.filter(isLive).sort((a, b) => a.order - b.order)
  return { projects: new Map(projects.map(p => [p.id, p])), tasks: new Map(list.map(t => [t.id, t])), list, notes: notes.filter(isLive), milestones: new Map(milestones.filter(isLive).map(m => [m.id, m.title])), statuses: new Map(statuses.map(s => [s.id, s.title])) }
}
const statusOf = (t: Pick<Task, 'status' | 'customStatus'>, w: World) => (t.customStatus && w.statuses.get(t.customStatus)) || t.status
const box = (done: boolean) => (done ? '- [x]' : '- [ ]')
const labelOf = (t: Task, w: World) => { const p = w.projects.get(t.projectId ?? ''); return `${t.number && p ? `${taskKey(t, p)} ` : ''}${t.title}` }

function taskText(t: Task, w: World): Written {
  const facts: [string, string | null | undefined][] = [
    ['Status', statusOf(t, w)], ['Priority', t.priority === 'None' ? null : t.priority], ['Size', t.size],
    ['Starts', t.startDate], ['Due', t.dueDate && [t.dueDate, t.dueTime ?? (t.dueBlock && blockLabel(t.dueBlock).toLowerCase())].filter(Boolean).join(' ')],
    ['Finished', t.completedAt?.slice(0, 10)], ['Project', w.projects.get(t.projectId ?? '')?.name], ['Milestone', t.milestoneId && w.milestones.get(t.milestoneId)], ['Part of', t.parentId && w.tasks.get(t.parentId)?.title],
    ['Labels', t.labels.join(', ')], ['Waits for', t.blockedBy.flatMap(id => w.tasks.get(id)?.title ?? []).join(', ')], ['GitHub', t.links.map(l => (l.kind === 'issue' || l.kind === 'pr' ? `${l.repo}#${l.ref}` : `${l.repo} ${l.kind} ${l.ref}`)).join(', ')], ['From', t.sourceUrl],
  ]
  const kids = w.list.filter(k => k.parentId === t.id), notes = w.notes.filter(n => n.taskId === t.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const body = [
    facts.filter(([, v]) => v).map(([k, v]) => `- **${k}:** ${v}`).join('\n'),
    t.description,
    t.acceptance.length && `## Done when\n\n${t.acceptance.map(a => `${box(a.done)} ${a.text}`).join('\n')}`,
    kids.length && `## Subtasks\n\n${kids.map(k => `${box(k.status === 'Done')} ${labelOf(k, w)}`).join('\n')}`,
    notes.length && `## Notes\n\n${notes.map(n => `### ${n.title || `${n.kind[0].toUpperCase()}${n.kind.slice(1)}`}, ${n.createdAt.slice(0, 10)}\n\n${n.body}`).join('\n\n')}`,
  ].filter(Boolean).join('\n\n')
  return { name: shorten(labelOf(t, w)), title: labelOf(t, w), body, projectId: t.projectId }
}

function taskRows(tasks: Task[], w: World) {
  const rows = tasks.map(t => [taskKey(t, w.projects.get(t.projectId ?? '')), t.title, statusOf(t, w), t.priority === 'None' ? '' : t.priority, t.size, t.startDate, t.dueDate, t.completedAt?.slice(0, 10), t.milestoneId && w.milestones.get(t.milestoneId), t.parentId && w.tasks.get(t.parentId)?.title, t.labels.join(', ')])
  return [['Key', 'Title', 'Status', 'Priority', 'Size', 'Starts', 'Due', 'Finished', 'Milestone', 'Part of', 'Labels'], ...rows]
}

/* ── What a screen asks for ── */

export type Kept = { type: 'note'; items: Note[] } | { type: 'doc'; items: Doc[] } | { type: 'task'; items: Task[] } | { type: 'snippet'; items: Snippet[] }

/** `+`: all of them in one file. */
export type RecordFormat = TextFormat | `${TextFormat}+` | 'code' | 'json'

/** What of them is a text, and which are files of their own. */
export async function writtenOf({ type, items }: Kept): Promise<{ texts: Written[]; files: Doc[] }> {
  const w = type === 'task' || type === 'note' ? await world() : null, files: Doc[] = []
  const texts = items.flatMap((r): Written[] => {
    if (type === 'note') return [noteText(r as Note, w!.tasks.get((r as Note).taskId ?? ''))]
    if (type === 'task') return [taskText(r as Task, w!)]
    if (type === 'snippet') return [snippetText(r as Snippet)]
    if ((r as Doc).format === 'file') { files.push(r as Doc); return [] }
    return [docText(r as Doc)]
  })
  return { texts, files }
}

/** Everything DevFlow keeps of them, with names where it keeps ids. */
async function toJson({ type, items }: Kept) {
  const w = await world()
  return JSON.stringify(items.map(r => {
    const { deletedAt: _, order: __, ...rest } = r as unknown as Record<string, unknown>
    return { type, ...rest, project: w.projects.get(r.projectId ?? '')?.name ?? null, ...('taskId' in r ? { task: r.taskId ? w.tasks.get(r.taskId)?.title ?? null : null } : {}),
      ...(type === 'task' ? { key: taskKey(r as Task, w.projects.get(r.projectId ?? '')), status: statusOf(r as Task, w), milestone: w.milestones.get((r as Task).milestoneId ?? '') ?? null } : {}) }
  }), null, 2)
}

/** Each as a file of its own, or with a `+` all in one called `name`. A snippet is its code unless something else is asked for. */
export async function recordFiles(kept: Kept, format?: RecordFormat, name = 'DevFlow'): Promise<OutFile[]> {
  const { type, items } = kept, as = format ?? (type === 'snippet' ? 'code' : 'md')
  if (as === 'json') return [{ path: `${safeName(name)}.json`, read: () => toJson(kept), type: 'application/json' }]
  const out = new Records(as === 'code' ? 'md' : as.replace('+', '') as TextFormat)
  if (as.endsWith('+')) {
    const { texts, files } = await writtenOf(kept)
    if (texts.length) await out.texts('', name, texts)
    for (const f of files) await out.attached('', f)
    return out.files
  }
  const w = type === 'task' || type === 'note' ? await world() : null
  for (const r of items) {
    if (type === 'note') await out.note('', r as Note, w!.tasks.get((r as Note).taskId ?? ''))
    else if (type === 'doc') await out.doc('', r as Doc)
    else if (type === 'task') await out.task('', r as Task, w!)
    else if (as === 'code') out.snippet('', r as Snippet)
    else await out.text('', snippetText(r as Snippet))
  }
  return out.files
}

/** The path of every folder, below `dir`. A folder whose parent is gone is at the top, as it shows in DevFlow. */
function places(out: Bundle, dir: string, folders: Folder[]) {
  const at = new Map<string, string>(), byId = new Map(folders.map(f => [f.id, f]))
  const place = (f: Folder, seen: string[] = []): string => {
    if (!at.has(f.id)) {
      const parent = f.parentId && !seen.includes(f.parentId) ? byId.get(f.parentId) : undefined
      at.set(f.id, out.folder(parent ? place(parent, [...seen, f.id]) : dir, f.name))
    }
    return at.get(f.id)!
  }
  folders.forEach(f => place(f))
  return (id: string | null | undefined) => (id && at.get(id)) || dir
}

export type Placed = Extract<Kept, { type: 'note' | 'doc' }>
/** The ids of a folder and of all inside it; without one, of all there are. */
function under(folders: Folder[], top: Folder | null) {
  const inside = new Set(top ? [top.id] : folders.map(f => f.id))
  if (top) for (let n = 0; n !== inside.size;) { n = inside.size; for (const f of folders) if (f.parentId && inside.has(f.parentId)) inside.add(f.id) }
  return inside
}
/** Those in a folder or anywhere inside it. */
export function itemsIn(kept: Placed, folders: Folder[], top: Folder | null): Placed {
  if (!top) return kept
  const inside = under(folders, top)
  return { ...kept, items: (kept.items as (Note | Doc)[]).filter(r => inside.has(r.folderId ?? '')) } as Placed
}

/** Notes or docs of a project, in the folders they are in: all of them, or those in one folder and the ones inside it. */
export async function placedFiles(kept: Placed, folders: Folder[], top: Folder | null, as?: TextFormat): Promise<OutFile[]> {
  const inside = under(folders, top), { items } = itemsIn(kept, folders, top), used = new Set<string>()
  for (const r of items) for (let id = r.folderId; id && !used.has(id) && inside.has(id); id = folders.find(f => f.id === id)?.parentId ?? null) used.add(id)
  const out = new Records(as), w = await world(), of = places(out, '', folders.filter(f => used.has(f.id) && f.id !== top?.id).map(f => (f.parentId === top?.id ? { ...f, parentId: null } : f)))
  for (const r of items) kept.type === 'note' ? await out.note(of(r.folderId), r as Note, w.tasks.get((r as Note).taskId ?? '')) : await out.doc(of(r.folderId), r as Doc)
  return out.files
}

/** A folder with its notes, its docs and the folders inside it. */
export async function folderFiles(folder: Folder, as?: TextFormat): Promise<OutFile[]> {
  const [all, notes, docs, w] = await Promise.all([db.folders.where('projectId').equals(folder.projectId).toArray(), db.notes.where('projectId').equals(folder.projectId).toArray(), db.docs.where('projectId').equals(folder.projectId).toArray(), world()])
  const live = all.filter(isLive), inside = under(live, folder)
  const out = new Records(as), of = places(out, '', live.filter(f => inside.has(f.id) && f.id !== folder.id).map(f => (f.parentId === folder.id ? { ...f, parentId: null } : f)))
  const texts = [...docs, ...notes].filter(isLive)
  for (const n of notes) if (isLive(n) && n.kind !== 'handoff' && inside.has(n.folderId ?? '')) await out.note(of(n.folderId), n, w.tasks.get(n.taskId ?? ''))
  for (const d of listedDocs(docs.filter(isLive), texts)) if (inside.has(d.folderId ?? '')) await out.doc(of(d.folderId), d)
  return out.files
}

export const KINDS = ['tasks', 'notes', 'docs', 'snippets', 'journal'] as const
export type Kind = (typeof KINDS)[number]
/** What belongs to no project. */
export const LOOSE = 'none'

async function overview(p: Project, tasks: Task[], w: World): Promise<Written> {
  const [phases, milestones] = await Promise.all([db.phases.where('projectId').equals(p.id).toArray(), db.milestones.where('projectId').equals(p.id).toArray()])
  const order = <T extends { order: number; deletedAt: string | null }>(l: T[]) => l.filter(isLive).sort((a, b) => a.order - b.order)
  const facts: [string, string | null | undefined][] = [['Status', (p.customStatus && w.statuses.get(p.customStatus)) || p.status], ['Target', p.targetDate], ['GitHub', p.repo && `https://github.com/${p.repo}`], ['Tasks', tasks.length ? `${tasks.filter(isClosed).length} of ${tasks.length} finished, ${progressOf(tasks.filter(t => t.status !== 'Cancelled')).percent}%` : null]]
  const kept = order(milestones), known = new Set(order(phases).map(f => f.id))
  const one = (m: (typeof kept)[number]) => [`### ${m.title}${m.completedAt ? ' (finished)' : ''}`, [m.targetDate && `Target: ${m.targetDate}`, m.finishLine].filter(Boolean).join('\n\n'), tasks.filter(t => t.milestoneId === m.id && !t.parentId).map(t => `${box(t.status === 'Done')} ${labelOf(t, w)}`).join('\n')].filter(Boolean).join('\n\n')
  const loose = kept.filter(m => !m.phaseId || !known.has(m.phaseId))
  const body = [p.goal, facts.filter(([, v]) => v).map(([k, v]) => `- **${k}:** ${v}`).join('\n'), p.description,
    ...order(phases).map(f => [`## ${f.title}`, f.goal, ...kept.filter(m => m.phaseId === f.id).map(one)].filter(Boolean).join('\n\n')),
    loose.length && `## ${known.size ? 'Other milestones' : 'Milestones'}\n\n${loose.map(one).join('\n\n')}`].filter(Boolean).join('\n\n')
  return { name: 'Overview', title: p.name, body, projectId: p.id }
}

/**
 * Whole projects, each in a folder of its own, with the kinds that were chosen. One project alone is at the top of the
 * .zip. `LOOSE` among the ids: what belongs to no project.
 */
export async function projectFiles(ids: string[], kinds: readonly Kind[], as?: TextFormat, table: TableFormat = 'csv'): Promise<OutFile[]> {
  const out = new Records(as), w = await world(), has = (k: Kind) => kinds.includes(k)
  const [folders, docs, snippets, journals] = await Promise.all([db.folders.toArray(), db.docs.toArray(), db.snippets.toArray(), has('journal') ? db.journals.toArray() : []])
  const alone = ids.length === 1 && !has('journal')
  for (const id of ids) {
    const p = id === LOOSE ? null : w.projects.get(id)
    if (p === undefined || p?.deletedAt) continue
    const mine = (r: { projectId: string | null }) => r.projectId === (p?.id ?? null)
    const tasks = w.list.filter(mine), notes = w.notes.filter(mine), written = docs.filter(d => isLive(d) && mine(d)), code = snippets.filter(s => isLive(s) && mine(s))
    const dir = alone ? '' : out.folder('', p?.name ?? 'No project'), own = folders.filter(f => isLive(f) && f.projectId === p?.id)
    if (p) await out.text(dir, await overview(p, tasks, w))
    if (has('tasks') && tasks.length) {
      const { path, read, type } = tableFile('Tasks', taskRows(tasks, w), table)
      out.add(dir, path, read, type)
      for (const t of tasks) await out.task(`${dir}Tasks/`, t, w)
    }
    if (has('notes')) {
      const of = places(out, `${dir}Notes/`, own)
      // A task's notes are in the task's own file, when tasks go along.
      for (const n of notes) if (!(n.taskId && has('tasks') && w.tasks.has(n.taskId))) await out.note(n.kind === 'handoff' ? `${dir}Handoffs/` : of(n.folderId), n, w.tasks.get(n.taskId ?? ''))
    }
    if (has('docs')) {
      const of = places(out, `${dir}Docs/`, own)
      for (const d of listedDocs(written, [...written, ...notes])) await out.doc(of(d.folderId), d)
    }
    if (has('snippets')) for (const s of code) out.snippet(`${dir}Snippets/`, s)
  }
  for (const j of (journals as Journal[]).filter(isLive)) await out.text('Journal/', journalText(j))
  return out.files
}

const MOOD = ['Bad', 'Low', 'OK', 'Good', 'Great'], ENERGY = ['Drained', 'Tired', 'OK', 'Fresh', 'Full of it']
const journalText = (j: Journal): Written => ({ name: `${j.date}${j.kind === 'week' ? ' week' : ''}`, title: `${j.kind === 'week' ? 'Week from ' : ''}${j.date}`, projectId: null, body: [[j.mood && `- **Mood:** ${MOOD[j.mood - 1]}`, j.energy && `- **Energy:** ${ENERGY[j.energy - 1]}`].filter(Boolean).join('\n'),
  ...j.answers.filter(a => a.answer.trim()).map(a => `## ${a.question}\n\n${a.answer}`), j.body].filter(Boolean).join('\n\n') })
/** Days and weeks of the journal. */
export const journalWritten = (list: Journal[]) => list.map(journalText)
