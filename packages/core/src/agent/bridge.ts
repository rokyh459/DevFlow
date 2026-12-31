/** How the connection to agents stands, as the background keeps it in chrome.storage.local (background/mcpBridge.ts) and Settings shows it. */
export const STATUS_KEY = 'devflow_mcp'

export type BridgeState = 'not-installed' | 'connecting' | 'ready' | 'disconnected'
export interface ConnectedAgent {
  /** The helper's number for its connection. */
  id: string
  /** Empty until it says who it is: a session started before DevFlow's helper was updated does so with its first request. */
  name: string
  version: string
  /** Name of the folder it was started in. */
  folder: string
  since: string
  lastTool?: string
  lastCallAt?: string
}
export interface BridgeStatus {
  state: BridgeState
  /** Agents (MCP servers) currently attached through the helper. */
  agents: number
  /** Who they are. Missing or empty with a helper that only counts them. */
  connected?: ConnectedAgent[]
  error: string | null
  lastTool: string | null
  lastCallAt: string | null
  extensionId: string
}
