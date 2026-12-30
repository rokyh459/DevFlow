import { z } from 'zod'
import { db } from '../database/db'
import { ActionError } from '../actions/registry'
import { ENGINES, loadServers, wire, type DbDatabase, type SchemaTable } from '../databases/client'
import { vaultKey } from '../databases/vault'
import { addColumns, applyEdits, changeColumn, findRelation, mergeErd, removeColumn, removeTable, renameTable, unrelate } from '../erd/edit'
import { addBlock, erdBlocks, erdFence, placesOf, putBlocks, type ErdBlock, type Places } from '../erd/block'
import { erdFromSchema, erdName } from '../erd/fromSchema'
import { ERD_BIG, erdOutline, erdRev } from '../erd/outline'
import { parseErd, type ErdEnd } from '../erd/parse'
import { DIALECTS, erdSql } from '../erd/sql'
import type { Doc } from '../model/schemas'
import type { Agent, AgentTool, ToolHost } from './tools'

/*
 * ER diagrams for agents. What a tool answers is paid for again on every later step, so an agent reads only the part it
 * asks for, sends only what changes, and never gets back what it sent. Where tables stand is left to DevFlow (erd/block.ts).
 */

type Add = <I>(name: string, title: string, description: string, input: z.ZodType<I>, annotations: AgentTool['annotations'], run: (input: I, agent: Agent) => Promise<unknown>, covers?: string[]) => void
type Write = (action: string, input: unknown, agent: Agent) => Promise<{ summary: string; runId: string | null; result: unknown }>

interface At { doc: Doc; blocks: ErdBlock[]; index: number; block: ErdBlock }
const names = (b: ErdBlock) => { const t = parseErd(b.text).tables.map(x => x.name); return `${b.title ? `“${b.title}”: ` : ''}${t.slice(0, 6).join(', ')}${t.length > 6 ? `, … (${t.length} tables)` : ''}` }
/** The diagram a doc has, or the one with this number when it has several. `fresh`: one more than there are is a new one. */
async function diagram(id: string, number?: number, fresh = false): Promise<At> {
  const doc = await db.docs.get(id)
  if (!doc || doc.deletedAt) throw new ActionError(`There is no doc ${id}.`, 'not_found')
  if (doc.format !== 'md') throw new ActionError(`“${doc.title}” is a ${doc.format === 'page' ? 'web page' : 'file'}: only a Markdown doc has ER diagrams.`)
  const blocks = erdBlocks(doc.body), index = number === undefined ? 0 : number - 1
  if (fresh && index === blocks.length) return { doc, blocks, index, block: { from: 0, to: 0, indent: '', info: {}, text: '', places: {} } }
  if (!blocks.length) throw new ActionError(`“${doc.title}” has no ER diagram. erd_edit with set adds one.`, 'not_found')
  if (blocks.length > 1 && number === undefined || !blocks[index]) throw new ActionError(`Say which with diagram: ${blocks.map((b, n) => `${n + 1} (${names(b)})`).join('; ')}`, 'not_found')
  return { doc, blocks, index, block: blocks[index] }
}
/** The doc with this diagram as it is now. */
const bodyWith = ({ doc, blocks, index, block }: At, text: string, places: Places) => {
  const made = { text, places: placesOf(text, places), title: block.title }
  return index >= blocks.length ? addBlock(doc.body, made) : putBlocks(doc.body, (b, i) => (i === index ? erdFence(made, b.indent) : undefined))
}
/** What there is now, in a few words, and the lines that can't be read. */
export function erdState(text: string) {
  const erd = parseErd(text), wrong = erd.problems.filter(p => p.level === 'error'), hints = erd.problems.filter(p => p.level === 'hint')
  const say = (list: typeof wrong) => list.slice(0, 8).map(p => `line ${p.line}: ${p.message}`)
  return { rev: erdRev(text), tables: erd.tables.length, relations: erd.relations.length, ...(wrong.length ? { problems: say(wrong) } : {}), ...(hints.length ? { hints: say(hints) } : {}) }
}

const which = z.number().int().min(1).optional()

export function addErdTools(add: Add, write: Write, host: ToolHost) {
  add('erd_read', 'Read an ER diagram', 'A doc’s ER diagram (```erd block) as text. id: the doc; diagram: which, from 1, if it has several. A large one gives names: then ask for tables. sql: CREATE TABLE statements instead.',
    z.object({ id: z.string(), diagram: which, detail: z.enum(['names', 'keys', 'all']).optional(), tables: z.array(z.string()).min(1).optional(), sql: z.enum(DIALECTS).optional() }).strict(), { readOnlyHint: true },
    async ({ id, diagram: n, detail, tables, sql }) => {
      const { block: { text: body } } = await diagram(id, n), erd = parseErd(body), missing = tables?.filter(t => !erd.byName.has(t)) ?? []
      if (missing.length) throw new ActionError(`The diagram has no table ${missing.join(', ')}. It has: ${erd.tables.map(t => t.name).join(', ').slice(0, 1500)}`, 'not_found')
      if (sql) {
        const made = erdSql(tables ? parseErd(erdOutline(body, 'all', tables)) : erd, sql)
        return `${made.notes.map(n => `-- ${n}\n`).join('')}${made.sql}`
      }
      const how = detail ?? (tables || body.length <= ERD_BIG ? 'all' : 'names')
      return `rev ${erdRev(body)}${how === 'all' ? '' : ` (${how} only)`}\n${erdOutline(body, how, tables)}`
    })

  add('erd_edit', 'Change an ER diagram', 'Only what changes. rename: { "users": "people", "users.mail": "email" }. remove: "users", "users.age" or "a.x > b.y". columns, added or changed: { "users": "email string unique\\nage int null" }. set: text of the new or replaced tables and relations. Done in that order. rev, from the last read, refuses it if changed since. arrange lays all out again; places: [x, y]. set adds one to a doc without, or with diagram one past the last.',
    z.object({
      id: z.string(), diagram: which, rev: z.string().optional(), set: z.string().optional(), columns: z.record(z.string(), z.string()).optional(), remove: z.array(z.string()).optional(), rename: z.record(z.string(), z.string()).optional(),
      arrange: z.boolean().optional(), places: z.record(z.string(), z.tuple([z.number(), z.number()])).optional(),
    }).strict(), { destructiveHint: false, openWorldHint: false },
    async (i, agent) => {
      const none = i.set && i.diagram === undefined && !erdBlocks((await db.docs.get(i.id))?.body ?? '').length, at = await diagram(i.id, none ? 1 : i.diagram, !!i.set), { doc, block } = at
      if (i.rev && i.rev !== erdRev(block.text)) throw new ActionError(`The diagram was changed since you read it: it is at rev ${erdRev(block.text)}. Read the part you change again with erd_read.`, 'conflict')
      let text = block.text, places = block.places
      /** What a name like users, users.age or auth.users.id means in the diagram as it is now. */
      const named = (name: string): ErdEnd | null => { const e = parseErd(`${text}\n${/^[\w$.-]+$/.test(name) || name.includes('"') ? name : quoted(name)} - x`).relations.at(-1)?.left; const t = e && parseErd(text).byName.get(e.table); return t && (e.column === null || t.columns.some(c => c.name === e.column)) ? e : null }
      const quoted = (name: string) => { const t = parseErd(text).tables.filter(x => name === x.name || name.startsWith(`${x.name}.`)).sort((a, b) => b.name.length - a.name.length)[0]; return !t ? `"${name}"` : name === t.name ? `"${name}"` : `"${t.name}"."${name.slice(t.name.length + 1)}"` }
      const need = (name: string) => { const e = named(name); if (!e) throw new ActionError(`The diagram has no “${name}”. Nothing was changed.`, 'not_found'); return e }
      for (const [from, to] of Object.entries(i.rename ?? {})) {
        const e = need(from), erd = parseErd(text), goal = e.column !== null && to.startsWith(`${e.table}.`) ? to.slice(e.table.length + 1) : to
        if (!goal.trim() || (e.column === null ? erd.byName.has(goal) : erd.byName.get(e.table)!.columns.some(c => c.name === goal))) throw new ActionError(`“${from}” can’t be called “${to}”: that name is taken or empty. Nothing was changed.`, 'conflict')
        text = applyEdits(text, e.column === null ? renameTable(erd, e.table, goal) : changeColumn(text, erd, e.table, e.column, { name: goal }))
        if (e.column === null && places[e.table]) { const { [e.table]: spot, ...rest } = places; places = { ...rest, [goal]: spot } }
      }
      for (const what of i.remove ?? []) {
        const erd = parseErd(text), piece = parseErd(`${text}\n${what}`), r = piece.relations.length > erd.relations.length ? piece.relations.at(-1)! : null
        if (r) {
          const there = findRelation(erd, r.left, r.right)
          if (!there) throw new ActionError(`The diagram has no relation “${what}”. Nothing was changed.`, 'not_found')
          text = applyEdits(text, unrelate(text, there))
          continue
        }
        const e = need(what)
        text = applyEdits(text, e.column === null ? removeTable(text, erd, e.table) : removeColumn(text, erd, e.table, e.column))
      }
      for (const [table, lines] of Object.entries(i.columns ?? {})) {
        const { table: name } = need(table), piece = parseErd(`t {\n${lines}\n}`)
        if (piece.problems.length || piece.tables.length !== 1) throw new ActionError(`columns of ${table}: ${piece.problems[0]?.message ?? 'one column to a line, without braces'} Nothing was changed.`)
        for (const c of piece.tables[0].columns) {
          const erd = parseErd(text), t = erd.byName.get(name)!, { name: called, type, pk, fk, unique, nullable, extra } = c
          text = applyEdits(text, t.columns.some(x => x.name === called) ? changeColumn(text, erd, name, called, { type, pk, fk, unique, nullable, extra }) : addColumns(text, t, [c]))
        }
      }
      if (i.set) {
        const wrong = parseErd(i.set).problems.filter(p => p.level === 'error')
        if (wrong.length) throw new ActionError(`set, line ${wrong[0].line}: ${wrong[0].message} Nothing was changed.`)
        text = mergeErd(text, i.set)
      }
      if (i.arrange) places = {}
      if (i.places) { for (const t of Object.keys(i.places)) if (!parseErd(text).byName.has(t)) throw new ActionError(`The diagram has no table “${t}”. Nothing was changed.`, 'not_found'); places = { ...places, ...i.places } }
      if (text === block.text && places === block.places) return { ok: true, unchanged: true, ...erdState(text) }
      const { runId } = await write('doc.update', { id: doc.id, body: bodyWith(at, text, places) }, agent)
      return { ok: true, runId, ...erdState(text) }
    })

  add('erd_import', 'Draw a database', 'A real database of the person as an ER diagram: structure only. Alone: the connections; with connection: its databases; with database too: a new doc with the diagram, or with id its tables brought into that doc’s, removing none.',
    z.object({ connection: z.string().optional(), database: z.string().optional(), tables: z.array(z.string()).optional(), id: z.string().optional(), diagram: which, projectId: z.string().nullable().optional(), folderId: z.string().optional(), title: z.string().optional() }).strict(), { destructiveHint: false, openWorldHint: false },
    async (i, agent) => {
      if (!host.db) throw new ActionError('Databases can’t be reached from here.')
      const ask = host.db
      let known = await loadServers()
      // Still locked: agents are answered in the background worker, which can't send itself the message a page gets the key with.
      if (known.some(s => 'sealed' in s)) {
        await vaultKey(async () => (await ask({ op: 'secretKey' }) as { key: string }).key).catch(() => {})
        known = await loadServers()
      }
      const servers = known.filter(s => ENGINES[s.engine]?.kind === 'databases' && s.engine !== 'mongodb')
      if (!i.connection) return { connections: servers.map(s => ({ name: s.name, engine: s.engine, ...(s.projects?.length ? { projects: s.projects } : {}), ...(s.only ? { projectDatabases: s.only } : {}) })), ...(servers.length ? {} : { note: 'None yet. The person connects one on DevFlow’s Databases page.' }) }
      const found = servers.filter(s => s.name.toLowerCase() === i.connection!.toLowerCase())
      if (found.length !== 1) throw new ActionError(found.length ? `Several connections are called “${i.connection}”. Ask the person to rename one.` : `There is no connection “${i.connection}”. Call erd_import without arguments for their names.`, 'not_found')
      const server = found[0]
      // What a server says when it refuses can name its address or user: that stays here.
      const read = async <T>(request: { op: string } & Record<string, unknown>) => { try { return await ask({ ...request, server: wire(server) }) as T } catch { throw new ActionError(`“${server.name}” couldn’t be read. Ask the person to open it on DevFlow’s Databases page, which says why.`) } }
      if (!i.database) return { databases: (await read<{ databases: DbDatabase[] }>({ op: 'databases' })).databases.filter(d => !d.system).map(d => d.name) }
      const { tables } = await read<{ tables: SchemaTable[] }>({ op: 'schema', database: i.database }), have = new Set(tables.map(erdName)), missing = i.tables?.filter(t => !have.has(t)) ?? []
      if (missing.length) throw new ActionError(`${i.database} has no table ${missing.join(', ')}. It has: ${[...have].join(', ').slice(0, 1500)}`, 'not_found')
      if (!tables.length) throw new ActionError(`${i.database} has no tables.`)
      const text = erdFromSchema(tables, i.tables && new Set(i.tables))
      if (i.id) {
        const none = i.diagram === undefined && !erdBlocks((await db.docs.get(i.id))?.body ?? '').length
        const at = await diagram(i.id, none ? 1 : i.diagram, true), now = mergeErd(at.block.text, text), only = parseErd(now).tables.filter(t => !have.has(t.name)).map(t => t.name)
        if (now !== at.block.text) await write('doc.update', { id: at.doc.id, body: bodyWith(at, now, at.block.places) }, agent)
        return { ok: true, id: at.doc.id, ...erdState(now), ...(only.length ? { onlyInDiagram: only.slice(0, 50) } : {}) }
      }
      const project = i.projectId ? (await db.projects.toArray()).find(p => !p.deletedAt && (p.id === i.projectId || p.key === i.projectId!.toUpperCase())) : null
      if (i.projectId && !project) throw new ActionError(`There is no project ${i.projectId}.`, 'not_found')
      const { result } = await write('doc.create', { projectId: project?.id ?? null, ...(i.folderId ? { folderId: i.folderId } : {}), title: i.title ?? `${i.database}: data model`, template: 'blank', format: 'md', body: addBlock('', { text, places: {} }) }, agent)
      return { ok: true, id: (result as Doc).id, ...erdState(text) }
    })
}
