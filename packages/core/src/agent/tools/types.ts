import type { ToolKit } from '../kit'
import { db } from '../../database/db'

export interface Agent { name: string; session: string | null }
/** What an agent sent, before it is checked. */
export type Sent = Record<string, unknown>
export interface AgentTool {
  name: string
  title: string
  description: string
  inputSchema: unknown
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  /** The action it runs, for the check that no action is left without a tool. */
  covers?: string[]
  /** Still answers, but isn't listed: the older name of something. */
  hidden?: boolean
  run(input: unknown, agent: Agent): Promise<unknown>
}
/** What the tools need from outside core. The background gives it (background/mcpBridge.ts). */
export interface ToolHost {
  openPage(page: string): void
  /** Syncs now, for `backup_now`. */
  sync(): Promise<unknown>
  /** Adds the tools of modules, in their place in the list. */
  addTools(kit: ToolKit): void
  /** Asks the helper about a database. Without it there are none. */
  db?(request: { op: string } & Record<string, unknown>): Promise<unknown>
}
