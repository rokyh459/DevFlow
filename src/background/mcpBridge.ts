import { agentTools, runTool, toolList, type AgentTool } from '../core/agent/tools'
import { getAuth } from '../core/session'
import { openPage } from './pages'
import { homeWorkspace, withWorkspace } from '../core/workspace/scope'
import { getWorkspace, listWorkspaces } from '../core/workspace/registry'

/**
 * The extension's end of the MCP connection. DevFlow opens a native-messaging port to the helper
 * ("com.devflow.mcp", installed by `npx devflow-chrome-mcp install`); the helper relays tool calls from
 * agents, and they run here in the service worker, so no DevFlow tab has to be open. An open native port
 * also keeps the worker alive.
 */
export const HOST_NAME = 'com.devflow.mcp'
export const STATUS_KEY = 'devflow_mcp'

export type BridgeState = 'not-installed' | 'connecting' | 'ready' | 'disconnected'
export interface BridgeStatus {
  state: BridgeState
  /** Agents (MCP servers) currently attached through the helper. */
  agents: number
  error: string | null
  lastTool: string | null
  lastCallAt: string | null
  extensionId: string
}

let port: chrome.runtime.Port | null = null
let tools: AgentTool[] | null = null
let status: BridgeStatus = { state: 'connecting', agents: 0, error: null, lastTool: null, lastCallAt: null, extensionId: chrome.runtime.id }

const setStatus = (patch: Partial<BridgeStatus>) => {
  status = { ...status, ...patch }
  chrome.storage.local.set({ [STATUS_KEY]: status })
}

const getTools = () => (tools ??= agentTools({ openPage: page => { openPage(page) } }))

const MAX_REPLY = 900_000 // Chrome caps extension → helper messages at 1 MB

/** Requests over 1 MB (an uploaded file) come from the helper in parts: base64 pieces of the JSON. */
const parts = new Map<string, string[]>()
function joinPart(message: { id: string; index: number; count: number; data: string }) {
  const got = parts.get(message.id) ?? Array<string>(message.count)
  got[message.index] = message.data
  parts.set(message.id, got)
  if (got.filter(p => p !== undefined).length < message.count) return null
  parts.delete(message.id)
  const bytes = got.map(p => Uint8Array.from(atob(p), c => c.charCodeAt(0)))
  const all = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0))
  bytes.reduce((at, b) => { all.set(b, at); return at + b.length }, 0)
  return JSON.parse(new TextDecoder().decode(all))
}

async function onMessage(message: any): Promise<unknown> {
  if (message?.type === 'part') {
    const whole = joinPart(message)
    return whole ? onMessage(whole) : undefined
  }
  if (message?.type === 'clients') {
    setStatus({ agents: message.count })
    return
  }
  if (message?.type !== 'request') return
  const reply = (body: object) => port?.postMessage({ type: 'response', id: message.id, ...body })
  try {
    if (message.method === 'tools/list') return reply({ result: { tools: toolList(getTools()) } })
    if (message.method === 'tools/call') {
      const { name, arguments: args } = message.params ?? {}
      // Agents work in the workspace open in DevFlow.
      let result = await withWorkspace(homeWorkspace(), async () => {
        if (!(await getAuth())) return { content: [{ type: 'text', text: 'Nobody is signed in to this DevFlow workspace. Ask the person to open DevFlow and sign in with GitHub.' }], isError: true }
        const agent = { name: String(message.client?.name || 'Agent').slice(0, 40), session: message.client?.session ? String(message.client.session) : null }
        setStatus({ lastTool: name, lastCallAt: new Date().toISOString() })
        return runTool(getTools(), name, args, agent)
      })
      if (JSON.stringify(result).length > MAX_REPLY) {
        result = { content: [{ type: 'text', text: 'The answer is too large to send. Ask for less (use limit, or a narrower question).' }], isError: true }
      }
      return reply({ result })
    }
    reply({ error: { message: `Unknown method ${message.method}` } })
  } catch (error) {
    reply({ error: { message: (error as Error).message } })
  }
}

/** Connect again, so the helper learns that someone signed in or out. */
export async function reconnectBridge() {
  port?.disconnect()
  port = null
  await connectBridge()
}

/** Connect to the helper if it's installed. Safe to call often: does nothing while connected. */
export async function connectBridge() {
  if (port) return
  if (!chrome.runtime.connectNative) return setStatus({ state: 'not-installed', error: 'This browser does not support native messaging.' })
  setStatus({ state: 'connecting', error: null })
  let p: chrome.runtime.Port
  try {
    p = chrome.runtime.connectNative(HOST_NAME)
  } catch (error) {
    return setStatus({ state: 'not-installed', error: (error as Error).message })
  }
  port = p
  p.onMessage.addListener(m => { onMessage(m) })
  p.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError?.message ?? null
    if (port === p) port = null
    parts.clear()
    const missing = !!error && /not found|forbidden|not allowed/i.test(error)
    setStatus({ state: missing ? 'not-installed' : 'disconnected', agents: 0, error })
  })
  const auth = await getAuth(homeWorkspace())
  const ws = await getWorkspace(homeWorkspace())
  const many = (await listWorkspaces()).length > 1
  p.postMessage({
    type: 'hello',
    version: chrome.runtime.getManifest().version,
    id: chrome.runtime.id,
    // The helper calls this field workspace; older versions show it as is.
    workspace: auth ? (many && ws ? `${ws.name} · @${auth.login}` : `@${auth.login}`) : null,
    tools: toolList(getTools()),
  })
  // If the helper is missing, onDisconnect fires right away; otherwise we're up.
  setTimeout(() => { if (port === p) setStatus({ state: 'ready', error: null }) }, 300)
}
