import { z } from 'zod'
import type { AgentTool, Agent, Sent } from './types'
import type { JsonSchema } from './jsonSchema'
import type { AnyRecord, Doc, Task } from '../../model/schemas'
import { toSchema, recordSchema, lines, signature } from './shape'
import { ActionError, execute, getAction } from '../../actions/registry'
import { resolveIds, WAIT_MS } from './ids'
import { news, answer } from './tell'
import { db } from '../../database/db'
import { taskKey } from '../../model/plan'
import { erdBlocks, erdFromAgent } from '../../erd/block'
import { erdState } from '../erd'
import { checkDoc } from '../../docs/validate'
import { fromAgent } from '../../drawing/agents'
import { requestRepoActions, waitForApproval } from '../../actions/repoActions'

interface Extra { prepare?: (input: Sent, agent: Agent) => Promise<{ input: Sent; drawn: string[] }>; quiet?: boolean; hidden?: boolean }
export interface GateDef { name: string; description: string; input: z.ZodType }

/** The helpers every group of tools is made with. What they make goes in `tools`, in the order it is made. */
export function createBuilder() {
  const tools: AgentTool[] = []
  const add = <I>(name: string, title: string, description: string, input: z.ZodType<I>, annotations: AgentTool['annotations'], run: (input: I, agent: Agent) => Promise<unknown>, covers?: string[]) => {
    tools.push({
      name, title, description, inputSchema: toSchema(input), annotations, covers,
      async run(raw, agent) {
        const parsed = input.safeParse(raw ?? {})
        if (!parsed.success) throw new ActionError(parsed.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '))
        return run(parsed.data, agent)
      },
    })
  }
  const perform = (action: string, input: unknown, agent: Agent) => execute(action, input, { via: 'agent', actor: agent.name, session: agent.session })
  const write = async (action: string, input: unknown, agent: Agent) => {
    const r = await perform(action, input, agent)
    return { ok: true, summary: r.summary, runId: r.runId, result: r.result }
  }
  /** The same for a change that has nothing to tell but that it was made. */
  const done = async (action: string, input: unknown, agent: Agent) => { const { result: _r, ...r } = await write(action, input, agent); return r }
  /** A tool that runs one local action. `quiet`: its summary says all there is to say. */
  const action = (name: string, tool: string, description?: string, { prepare, quiet, hidden }: Extra = {}) => {
    const def = getAction(name)!, fresh = !name.endsWith('.update'), defaults = (z.toJSONSchema(def.input, { io: 'input', unrepresentable: 'any' }) as JsonSchema).properties
    tools.push({
      name: tool, title: def.title, description: description ?? def.description, inputSchema: recordSchema(def.input, fresh), covers: [name], ...(hidden ? { hidden } : {}),
      annotations: { destructiveHint: !!def.destructive, openWorldHint: false },
      async run(sent, agent) {
        const raw = sent as Sent | undefined, asked = await resolveIds(raw ?? {}, name.startsWith('task.')), ready = prepare ? await prepare(asked, agent) : { input: asked, drawn: [] }
        const r = await perform(name, ready.input, agent), record = r.result as AnyRecord | undefined
        const out: Record<string, unknown> = { ok: true, runId: r.runId }
        const plainChange = /\.(create|update)$/.test(name) && !(name === 'task.update' && raw?.status) // finishing one that repeats makes the next, and the summary says so
        if (!plainChange) out.summary = r.summary
        if (!quiet && record?.id) {
          const { projectId: _p, ...rest } = news(record, r.changes.find(c => c.id === record.id)?.before, [raw, asked, ready.input], defaults)
          const project = record.number && record.projectId ? await db.projects.get(record.projectId) : null
          if (record.number && project && r.changes.some(c => c.id === record.id && (c.before as Task | null)?.number !== record.number)) {
          delete rest.id
          rest.key = taskKey(record as Task, project)
        }
          if (prepare) delete rest.body
          if (Object.keys(rest).length) out.result = rest
        } else if (!quiet && record !== undefined && !record?.id) out.result = record
        if (ready.drawn.length) Object.assign(out, { diagrams: ready.drawn, note: 'Each diagram is a drawing now. To change one later, get the doc and edit its ```mermaid block there, with the first line as it is.' })
        // What its ER diagrams were read as, in a few words: a line that can't be read is said at once.
        if (prepare && raw?.body) { const erd = erdBlocks(String(raw.body)).filter(b => b.info.outline === undefined).map(b => erdState(b.text)); if (erd.length) Object.assign(out, { erd }) }
        return out
      },
    })
  }

  /** A Markdown doc's diagrams, drawn before it is saved. */
  const drawDiagrams = async (sent: Sent, agent: Agent) => {
    if (typeof sent.body !== 'string') return { input: sent, drawn: [] }
    const input = sent as Partial<Doc> & { body: string }
    const doc = typeof input.id === 'string' ? await db.docs.get(input.id) : undefined
    if ((doc?.format ?? input.format ?? 'md') !== 'md' || doc?.deletedAt) return { input, drawn: [] }
    checkDoc({ format: 'md', template: input.template ?? doc?.template, body: input.body }) // refused before anything is drawn
    const place = { title: input.title ?? doc?.title ?? '', projectId: doc?.projectId ?? input.projectId ?? null, folderId: input.folderId ?? doc?.folderId ?? null }
    const erd = erdFromAgent(input.body, doc?.body ?? '')
    if (erd.problem) throw new ActionError(erd.problem, 'conflict')
    const { body, drawn } = await fromAgent(erd.body, doc?.body ?? '', place, async (name, x) => (await write(name, x, agent)).result)
    return { input: { ...input, body }, drawn }
  }

  /**
   * A tool for changes outside DevFlow: whatever it does waits for the person. Its actions are in the schema, not in the
   * description: some agents cut a description after 2,000 characters.
   */
  const gateTool = (name: string, title: string, what: string, defs: GateDef[], { hidden = false, of = 'Google', shared = [] as string[] } = {}) => tools.push({
    name, title, hidden, covers: defs.map(d => d.name),
    description: `${what} The person allows it in DevFlow first; at "waiting", tell them and call approval_wait. "done": saved, no need to read it again. Send related changes in one call; they run in order.`,
    inputSchema: {
      type: 'object', required: ['changes'],
      properties: {
        changes: {
          type: 'array', maxItems: 20,
          description: `action(input): text unless a type is given, ? optional, = default.${shared.length ? ` Every input also needs ${shared.join(', ')}.` : ''}\n${lines(defs, shared)}`,
          items: { type: 'object', required: ['action', 'input'], properties: { action: { type: 'string' }, input: { type: 'object' } } },
        },
      },
    },
    annotations: { destructiveHint: true, openWorldHint: true },
    async run(raw, agent) {
      const parsed = z.object({ changes: z.array(z.object({ action: z.string(), input: z.unknown() }).strict()).min(1).max(20) }).strict().safeParse(raw)
      if (!parsed.success) throw new ActionError('Pass changes: [{ action, input }].')
      const changes = []
      for (const c of parsed.data.changes) {
        const def = defs.find(d => d.name === c.action)
        if (!def) throw new ActionError(`There is no ${of} action “${c.action}” here. Use: ${defs.map(d => d.name).join(', ')}.`)
        const input = await resolveIds(c.input, false), checked = def.input.safeParse(input ?? {})
        // The whole line again, so the next try is right.
        if (!checked.success) throw new ActionError(`${c.action}: ${checked.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}. It takes ${signature(def)}.`)
        changes.push({ action: c.action, input })
      }
      const out = await requestRepoActions(changes, { agent: agent.name, session: agent.session })
      return out.state === 'done' ? { status: 'done', results: out.results, summary: out.summary } : answer(await waitForApproval(out.approvalId, WAIT_MS))
    },
  })

  return { tools, add, perform, write, done, action, drawDiagrams, gateTool }
}
export type Builder = ReturnType<typeof createBuilder>
