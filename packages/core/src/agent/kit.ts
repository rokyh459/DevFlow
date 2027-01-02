import type { z } from 'zod'
import type { Agent, AgentTool } from './tools'

/** What a module needs to add its own tools: the same helpers the tools in tools.ts are made with. */
export interface ToolKit {
  add<I>(name: string, title: string, description: string, input: z.ZodType<I>, annotations: AgentTool['annotations'], run: (input: I, agent: Agent) => Promise<unknown>, covers?: string[]): void
  push(tool: AgentTool): void
  /** Asks the helper on this computer. Without it there is none. */
  db?(request: { op: string } & Record<string, unknown>): Promise<unknown>
  /** Runs a local action as the agent. */
  perform(action: string, input: unknown, agent: Agent): Promise<{ summary: string; runId: string | null; result: unknown }>
  /** Keys such as DF-12 become ids. */
  resolveIds<T>(input: T, idIsTask: boolean): Promise<T>
  /** What an action takes, in one line, and all of a list's. */
  signature(def: { name: string; input: z.ZodType }): string
  lines(defs: { name: string; description: string; input: z.ZodType }[]): string
}
