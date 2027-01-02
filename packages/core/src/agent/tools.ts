import type { ToolHost, AgentTool, Agent } from './tools/types'
import { createBuilder } from './tools/builder'
import { addStart } from './tools/start'
import { addPlan } from './tools/plan'
import { addRecords } from './tools/records'
import { addWork } from './tools/work'
import { addRepo, addAccount } from './tools/repo'
import { pageOf, offset } from './tools/tell'
import { resolveIds } from './tools/ids'
import { signature, lines } from './tools/shape'
import { addGoogle } from './tools/google'
import { addSafety } from './tools/safety'
import { listActions } from '../actions/registry'
import '../notify/actions'
import { shows } from '../modules/flags'
import { answerText } from './compact'
import { listSkillsRepoActions } from '../actions/skillsRepo'
import { addSkillTools } from './skills'

/** DevFlow as MCP tools. Anything a person can do, an agent can too, except sign in and give itself permission. */
export type { Agent, AgentTool, ToolHost } from './tools/types'

export function agentTools(host: ToolHost): AgentTool[] {
  const builder = createBuilder(), { tools, add, perform, gateTool } = builder, push = (tool: AgentTool) => { tools.push(tool) }
  addStart(builder, host)
  addPlan(builder)
  addRecords(builder, host)
  addWork(builder)
  addRepo(builder)
  addSkillTools({ add, push, pageOf, offset })
  gateTool('skill_write', 'Change a skills repo', 'Edit or create a skill in a connected skills repo, for every project that uses it.', listSkillsRepoActions(), { of: 'skills' })
  host.addTools({ add, push, db: host.db, perform, resolveIds, signature, lines: defs => lines(defs, []) })
  addAccount(builder)
  addGoogle(builder)
  addSafety(builder, host)
  return tools
}

/** Run a tool and shape the answer for MCP. */
export async function runTool(tools: AgentTool[], name: string, input: unknown, agent: Agent) {
  const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) })
  const tool = tools.find(t => t.name === name && shows('tools', name))
  if (!tool) return text(`There is no tool ${name}.`, true)
  try {
    const result = await tool.run(input ?? {}, agent)
    return text(answerText(result))
  } catch (error) {
    return text((error as Error).message, true)
  }
}
export const toolList = (tools: AgentTool[]) => tools.filter(t => !t.hidden && shows('tools', t.name)).map(({ run: _r, covers: _c, hidden: _h, ...t }) => t)
/** Actions an agent should be able to do. */
export const agentActions = () => listActions().filter(a => !a.internal).map(a => a.name)
