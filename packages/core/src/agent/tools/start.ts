import type { Builder } from './builder'
import type { ToolHost } from './types'
import { z } from 'zod'
import { READ } from './shape'
import { liveOf } from '../../records'
import { shows, isOn } from '../../modules/flags'
import { allTasks, getProject, docsOf, DOCS, more, ownStatuses, ready, docBrief, newest, taskContext } from './context'
import { type Task, type Project, AGENT_TYPES, type EntityType, type Doc, TASK_STATUS } from '../../model/schemas'
import { parseRepo } from '../../github/types'
import { progressOf, isClosed, isLive, taskKey } from '../../model/plan'
import { db } from '../../database/db'
import { currentHandoffs, readHandoff } from '../../model/handoff'
import { own, brief, tidy, repoBrief, readable } from './tell'
import { cachedSnapshot } from '../../github/repo'
import { today, projectId, taskId } from './ids'
import { search, searchRecords, findTask } from '../../query'
import { ActionError } from '../../actions/registry'
import { codeMapInput, askCodeMap } from '../codeMap'
import { GUIDES } from '../guide'

/** Where an agent begins: the overview, search, one record, a page, and how to write. */
export function addStart({ add, write }: Builder, host: ToolHost) {
  add('overview', 'Start here', 'Your starting point. Without arguments: every project and what is going on. With repo (a git remote URL or owner/name) or projectId: that project in detail, with what is in progress, handed off and ready.',
    z.object({ repo: z.string().optional().describe('Output of `git remote get-url origin`, or owner/name'), projectId: z.string().optional().describe('Id or key, e.g. DF') }).strict(), READ,
    async ({ repo, projectId: pid }) => {
      const projects = (await liveOf('project')).sort((a, b) => a.order - b.order), withTasks = shows('tools', 'tasks')
      const { list, byId } = withTasks ? await allTasks() : { list: [] as Task[], byId: new Map<string, Task>() }
      let project: Project | undefined
      if (pid) project = await getProject(pid)
      else if (repo) {
        const name = parseRepo(repo)
        project = projects.find(p => p.repo?.toLowerCase() === name?.toLowerCase())
        if (!project) return { found: false, note: `No project is connected to ${name ?? repo}. Use one of these, or offer to create one with project_create.`, projects: projects.map(p => ({ key: p.key, name: p.name, repo: p.repo })) }
      }
      if (!project) {
        const docs = await docsOf(null)
        return {
          projects: projects.map(p => {
            const mine = list.filter(t => t.projectId === p.id)
            return { key: p.key, name: p.name, status: p.status, goal: p.goal, repo: p.repo, progress: progressOf(mine).percent, openTasks: mine.filter(t => !isClosed(t)).length, inProgress: mine.filter(t => t.status === 'In Progress').length }
          }),
          inbox: list.filter(t => !t.projectId && !isClosed(t)).length,
          outsideProjects: {
            docs: docs.slice(0, DOCS).map(d => ({ id: d.id, title: d.title })), ...more(docs),
            notes: (isOn('notes') ? await db.notes.toArray() : []).filter(n => isLive(n) && !n.projectId && !n.taskId).map(n => ({ id: n.id, title: n.title || n.body.split('\n')[0].slice(0, 80) })),
          },
        }
      }
      const p = project
      const mine = list.filter(t => t.projectId === p.id)
      const handoffs = isOn('handoffs') ? currentHandoffs(await own('notes', p.id), byId) : []
      // The ones for the whole project always come along, however many tasks were handed off after them.
      const handedOff = [...handoffs.filter(n => !n.taskId).slice(0, 5), ...handoffs.filter(n => n.taskId).slice(0, 5)]
      const snap = await cachedSnapshot(p.repo)
      const names = (status: string) => mine.filter(t => t.status === status).map(t => { const { status: _s, ...b } = brief(t, p, byId); return b })
      const { updatedAt: _u, color: _c, automation, ...facts } = tidy(p), docs = await docsOf(p.id)
      // Starting a task gives its handoff in full; here, what is next in it says enough to choose.
      const gist = (n: { taskId: string | null; body: string }) => { if (!n.taskId || n.body.length <= 400) return n.body; const next = readHandoff(n.body).next; const text = next ? `**Next**\n\n${next}` : n.body; return `${text.length > 400 ? `${text.slice(0, 400)}…` : text} (task_start gives the rest)` }
      return {
        project: { ...facts, ...(automation ? {} : { automation }), progress: progressOf(mine) },
        inProgress: names('In Progress'), inReview: names('In Review'),
        handedOff: handedOff.map(n => ({ id: n.id, ...(n.taskId ? { task: taskKey(byId.get(n.taskId)!, p) } : { about: 'the whole project' }), by: n.createdBy, at: n.createdAt, text: gist(n) })),
        ...(await ownStatuses()),
        ready: (withTasks ? await ready(p) : []).slice(0, 8).map(t => brief(t, p, byId)),
        late: (isOn('roadmap') ? await own('milestones', p.id) : []).filter(m => isLive(m) && !m.completedAt && m.targetDate && m.targetDate < today()).map(m => ({ id: m.id, title: m.title, targetDate: m.targetDate })),
        folders: (await own('folders', p.id)).filter(isLive).map(f => ({ id: f.id, name: f.name, parentId: f.parentId })),
        docs: docs.slice(0, DOCS).map(docBrief), ...more(docs),
        ...(snap ? { repo: { ...repoBrief(snap), repo: undefined } } : {}),
      }
    })
  add('search', 'Search', 'Find records by words, or a task by its key. Without text: the newest of types.',
    z.object({ text: z.string().optional(), types: z.array(z.enum(AGENT_TYPES as [EntityType, ...EntityType[]])).optional(), projectId: z.string().optional(), limit: z.number().int().min(1).max(100).default(20) }).strict(), READ,
    async i => {
      const within = i.projectId && await projectId(i.projectId), projects = new Map((await db.projects.toArray()).map(p => [p.id, p.key]))
      const hits = i.text?.trim() ? await search(i.text, { ...i, projectId: within })
        : (await searchRecords(i.types?.length ? i.types : undefined)).filter(r => !within || r.projectId === within).sort(newest).slice(0, i.limit).map(r => ({ type: r.type, id: r.id, title: r.title, projectId: r.projectId, key: r.key, snippet: '', updatedAt: r.updatedAt }))
      return hits.map(h => ({ type: h.type, ...(h.key && h.key !== 'Unsorted' ? { key: h.key } : { id: h.id }), title: h.title, ...(h.projectId && h.type !== 'project' && !within && h.type !== 'task' ? { project: projects.get(h.projectId) } : {}), ...(h.snippet && !h.title.startsWith(h.snippet) ? { snippet: h.snippet } : {}), updatedAt: h.updatedAt }))
    })
  add('get', 'Read one thing', 'Read a project, phase, milestone, note, doc or snippet in full, or a task with its notes, subtasks, links and docs.',
    z.object({ type: z.enum(AGENT_TYPES as [EntityType, ...EntityType[]]), id: z.string().describe('Id, or a key like DF-12 for a task') }).strict(), READ,
    async ({ type, id }) => {
      const row = type === 'task' ? await findTask(id) : type === 'project' ? await getProject(id) : await db.entityTable(type).get(id)
      if (!row) throw new ActionError(`There is no ${type} ${id}.`, 'not_found')
      if (!shows('records', type)) throw new ActionError('The person turned that part of DevFlow off.', 'not_found')
      return { ...(row.deletedAt ? { inTrash: true } : {}), ...(type === 'task' ? await taskContext(row as Task) : tidy(row)), ...(type === 'doc' ? await readable(row as Doc) : {}) }
    })
  add('tasks', 'List tasks', 'Tasks of a project (or Unsorted), filtered.',
    z.object({ projectId: z.string().nullable().describe('Id or key; null for Unsorted'), status: z.array(z.enum(TASK_STATUS)).optional(), milestoneId: z.string().optional(), label: z.string().optional(), limit: z.number().int().min(1).max(300).default(100) }).strict(), READ,
    async i => {
      const p = i.projectId ? await getProject(i.projectId) : undefined
      const { list, byId } = await allTasks()
      const found = list.filter(t => t.projectId === (p?.id ?? null) && (i.status ? i.status.includes(t.status) : !isClosed(t)) && (!i.milestoneId || t.milestoneId === i.milestoneId) && (!i.label || t.labels.includes(i.label)))
      return { total: found.length, tasks: found.sort((a, b) => a.order - b.order).slice(0, i.limit).map(t => brief(t, p, byId)) }
    })
  add('code_map', 'How the code hangs together', 'The map of a project’s linked folder on this computer: which files import which, what a change reaches, cycles, unused files, and routes with their sign-in checks and callers. TypeScript, JavaScript, PHP and Rust. Paths and names, never source. Quicker and surer than searching for imports.',
    codeMapInput, READ, async i => {
      if (!host.db) throw new ActionError('The folder can’t be reached from here.')
      return askCodeMap(host.db, (await getProject(i.projectId)).id, i)
    })
  add('open_page', 'Show the person something', 'Open DevFlow for the person at a page: "home", "inbox" (all tasks), "inbox/docs", "inbox/notes", "projects/<id>/roadmap" (or tasks, handoff, notes, docs, github, google), "projects/<id>/docs/<doc id>", "projects/<id>/tasks?task=<id>".',
    z.object({ page: z.string() }).strict(), {}, async ({ page }) => {
      // The app's addresses have ids in them; an agent knows a project and a task by their keys.
      const [, key] = /^#?\/?projects\/([A-Z][A-Z0-9]{0,4})(?=[/?]|$)/i.exec(page) ?? [], [, task] = /[?&]task=([A-Z][A-Z0-9]{0,4}-\d+)/i.exec(page) ?? []
      let to = page
      if (task) to = to.replace(`task=${task}`, `task=${await taskId(task)}`)
      if (key) to = to.replace(`projects/${key}`, `projects/${await projectId(key)}`)
      host.openPage(to)
      return { ok: true }
    })
  add('guide', 'How to write it', 'How DevFlow docs, roadmaps and handoffs are written. Read "docs" before your first doc: it has the templates and blocks every doc must use; "pages" before a web-page doc: the kit every page is built with; "files" to pull a folder onto this computer and keep it in sync; "google" before tying projects and tasks to Gmail, Calendar or Drive; "github" for all that repo_read and repo_write can do; "suggestions" when DevFlow took too many calls.',
    z.object({ topic: z.enum(['docs', 'pages', 'roadmap', 'handoff', 'files', 'google', 'github', 'suggestions']) }).strict(), READ, async ({ topic }) => GUIDES[topic])
}
