import type { JsonSchema } from './tools/jsonSchema'
import { z } from 'zod'
import { ActionError } from '../actions/registry'
import { github } from '../github/token'
import { splitRepo } from '../github/types'
import { asText, copiesIn, planAdd, planRemove, planUpdate, type Copy, type Planned } from '../skills/copies'
import { AGENTS, useWhen, type ProjectState } from '../skills/layout'
import { findSkill, loadLibraries } from '../skills/library'
import { connectedRepos } from '../skills/prefs'
import type { Agent, AgentTool } from './tools'

/**
 * Skills for agents. DevFlow can't touch files on this computer, so skill_project is done by two: the MCP server
 * (projectSkills.js) sends what the project has, this works out the files to write, and the server fetches them with
 * skill_files and writes them. The agent only sees what was done.
 */

const texts = z.string().max(2_000_000).nullable()
const shas = z.record(z.string(), z.string().regex(/^[0-9a-f]{40}$/))
const stateSchema = z.object({ upstream: texts, index: texts, agents: texts, copies: z.record(z.string(), shas), pointers: shas })
const projectInput = z.object({
  do: z.enum(['status', 'add', 'update', 'remove']),
  skills: z.array(z.string().trim().min(1)).max(50).default([]).describe('Name, or owner/repo:name. update takes all without it'),
  path: z.string().optional().describe('The project’s folder, if not the one you were started in'),
}).strict()
const callInput = projectInput.extend({ project: stateSchema.optional(), remote: z.string().nullable().optional() })

/** Base64 in one answer: Chrome takes 1 MB at most. */
const PART = 600_000
export const MAX_SKILL_FILE = 5_000_000

const told = (c: Copy) => ({ skill: c.skill, from: c.repo, commit: c.commit.slice(0, 7), state: c.state, ...(c.edited.length ? { edited: c.edited } : {}), ...(c.reason ? { why: c.reason } : {}) })
const short = (p: Planned) => p.done.map(d => ({ skill: d.skill, ...(d.from ? { from: d.from.slice(0, 7) } : {}), ...(d.to ? { to: d.to.slice(0, 7) } : {}) }))

type Add = <I>(name: string, title: string, description: string, input: z.ZodType<I>, annotations: AgentTool['annotations'], run: (input: I, agent: Agent) => Promise<unknown>) => void

export function addSkillTools({ add, push, pageOf, offset }: { add: Add; push(tool: AgentTool): void; pageOf(text: string, from: number): string; offset: z.ZodType<number, number | undefined> }) {
  add('skills', 'Skills', 'The person’s skills repos: list the skills or find some; with skill, read its SKILL.md and list its files; with path too, read that file.',
    z.object({ find: z.string().optional(), skill: z.string().optional().describe('Name, or owner/repo:name'), path: z.string().optional(), offset }).strict(),
    { readOnlyHint: true, openWorldHint: true },
    async i => {
      const gh = await github()
      if (i.skill) {
        const { library, skill } = await findSkill(i.skill, gh), file = skill.files.find(f => f.path === (i.path ?? 'SKILL.md'))
        if (!file) throw new ActionError(`There is no ${i.path} in ${skill.name}. It has: ${skill.files.map(f => f.path).join(', ')}.`, 'not_found')
        const text = asText(await gh.getBlob(splitRepo(library.repo), file.sha, true))
        if (text === null) return `${file.path} isn’t text (${file.size} bytes).`
        return i.path || i.offset ? pageOf(text, i.offset) : { from: library.repo, files: skill.files.map(f => f.path), text: pageOf(text, 0) }
      }
      const { libraries, errors } = await loadLibraries(gh)
      if (!libraries.length && !errors.length) return 'No skills repo is connected. The person connects one on DevFlow’s Skills page.'
      const words = (i.find ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      return {
        repos: libraries.map(l => ({
          repo: l.repo, skills: l.skills.filter(s => words.every(w => `${s.name} ${s.description}`.toLowerCase().includes(w))).map(s => ({ name: s.name, use: useWhen(s.description).slice(0, 300) })),
          ...(l.problems.length ? { unreadable: l.problems.map(p => `${p.path}: ${p.reason}`) } : {}),
        })),
        ...(errors.length ? { notRead: errors } : {}),
      }
    })

  const schema = z.toJSONSchema(projectInput, { io: 'input' }) as JsonSchema
  delete schema.$schema; delete schema.additionalProperties; delete schema.properties?.skills.default
  push({
    name: 'skill_project', title: 'Skills in a project', inputSchema: schema, annotations: { destructiveHint: true, openWorldHint: true },
    description: 'Add skills to the project folder you work in, bring its copies up to date, remove them, or see how they stand (status). Writes files there and commits nothing. A copy edited in the project is left alone.',
    async run(raw) {
      const parsed = callInput.safeParse(raw ?? {})
      if (!parsed.success) throw new ActionError(parsed.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '))
      const i = parsed.data
      if (!i.project) throw new ActionError('This session’s DevFlow server is from before skills. Ask the person to restart the agent session, then try again.')
      const remote = i.remote?.toLowerCase()
      if (remote && i.do !== 'status' && (await connectedRepos()).some(r => r.fullName.toLowerCase() === remote)) throw new ActionError('This folder is a skills repo itself. Go to the project the skill is for, or pass its path.')
      const gh = await github(), state: ProjectState = i.project, today = new Date().toISOString().slice(0, 10)
      const answer = (body: object, plan?: Planned) => JSON.stringify({ writes: plan?.change.writes ?? [], deletes: plan?.change.deletes ?? [], answer: body })
      if (i.do === 'add') {
        if (!i.skills.length) throw new ActionError('Say which skills to add. skills lists them.')
        const found = await Promise.all([...new Set(i.skills)].map(s => findSkill(s, gh))), names = found.map(f => f.skill.name)
        if (new Set(names).size < names.length) throw new ActionError('Two of these have the same name; a project can only have one.', 'conflict')
        const plan = await planAdd(gh, state, found, today)
        checkSizes(plan)
        return answer({ added: found.map(f => ({ skill: f.skill.name, from: f.library.repo, commit: f.commit.slice(0, 7) })), ...(state.agents === null ? { note: `There is no ${AGENTS} here, so no table of skills was changed.` } : {}) }, plan)
      }
      const { libraries, errors } = await loadLibraries(gh)
      if (i.do === 'status') return answer({ skills: (await copiesIn(gh, state, libraries)).map(told), ...(errors.length ? { notRead: errors } : {}) })
      const names = [...new Set(i.skills.map(s => s.split(':').pop()!))]
      if (i.do === 'remove') { const plan = await planRemove(gh, state, names, libraries); return answer({ removed: short(plan).map(d => d.skill) }, plan) }
      const plan = await planUpdate(gh, state, names, today, libraries)
      checkSizes(plan)
      return answer({ updated: short(plan), ...(plan.skipped.length ? { left: plan.skipped } : {}) }, plan)
    },
  })

  // Asked by the MCP server, never by an agent.
  push({
    name: 'skill_files', title: 'A part of a skill’s file', hidden: true, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true }, description: 'For DevFlow’s own MCP server.',
    async run(raw) {
      const i = z.object({ repo: z.string(), sha: z.string().regex(/^[0-9a-f]{40}$/), offset: z.number().int().min(0).default(0) }).strict().parse(raw)
      if (!(await connectedRepos()).some(r => r.fullName.toLowerCase() === i.repo.toLowerCase())) throw new ActionError(`${i.repo} isn’t connected.`, 'not_found')
      if (last?.sha !== i.sha) last = { sha: i.sha, data: await (await github()).getBlob(splitRepo(i.repo), i.sha, true) }
      const data = last.data.slice(i.offset, i.offset + PART), next = i.offset + data.length
      return JSON.stringify({ data, ...(next < last.data.length ? { next } : {}) })
    },
  })
}
/** The file being sent, so that its next part isn't downloaded again. */
let last: { sha: string; data: string } | null = null

function checkSizes(plan: Planned) {
  const big = plan.change.writes.filter(w => 'size' in w && w.size > MAX_SKILL_FILE)
  if (big.length) throw new ActionError(`Too large to add: ${big.map(w => w.path).join(', ')}. A skill’s files can be up to ${MAX_SKILL_FILE / 1_000_000} MB each.`)
}
