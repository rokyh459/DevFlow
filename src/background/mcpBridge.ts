import { createAgentApi } from '../core/agent/api'
import { agentTools, runTool, toolList, type AgentTool } from '../core/agent/tools'
import { db } from '../database/db'
import { getActiveWorkspaceId } from '../core/session'
import { runSync } from '../core/sync/runner'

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

const PAGES = ['today', 'inbox', 'mine', 'projects', 'roadmap', 'bugs', 'repos', 'issues', 'notes', 'snippets', 'time', 'reports', 'notifications', 'activity', 'sync', 'settings', 'trash']

let port: chrome.runtime.Port | null = null
let tools: AgentTool[] | null = null
let status: BridgeStatus = { state: 'connecting', agents: 0, error: null, lastTool: null, lastCallAt: null, extensionId: chrome.runtime.id }

const setStatus = (patch: Partial<BridgeStatus>) => {
  status = { ...status, ...patch }
  chrome.storage.local.set({ [STATUS_KEY]: status })
}

/** Open DevFlow (or reuse its tab) at a page. */
async function openPage(page: string) {
  const url = chrome.runtime.getURL(`index.html#/${page.replace(/^#?\/?/, '')}`)
  // getContexts finds DevFlow's own tabs without the "tabs" permission.
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] }).catch(() => [])
  const tab = contexts.find(c => c.documentUrl?.startsWith(chrome.runtime.getURL('index.html')) && c.tabId >= 0)
  if (tab) {
    await chrome.tabs.update(tab.tabId, { url, active: true })
    if (tab.windowId >= 0) await chrome.windows.update(tab.windowId, { focused: true })
  } else await chrome.tabs.create({ url })
}

function getTools() {
  tools ??= agentTools(createAgentApi({
    pages: PAGES,
    navigate: page => { openPage(page) },
    sync: workspaceId => runSync(workspaceId),
  }))
  return tools
}

const MAX_REPLY = 900_000 // Chrome caps extension → helper messages at 1 MB

async function onMessage(message: any) {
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
      setStatus({ lastTool: name, lastCallAt: new Date().toISOString() })
      let result = await runTool(getTools(), name, args)
      if (JSON.stringify(result).length > MAX_REPLY) {
        result = { content: [{ type: 'text', text: 'The answer is too large to send. Ask for less (use limit, where or search).' }], isError: true }
      }
      return reply({ result })
    }
    reply({ error: { message: `Unknown method ${message.method}` } })
  } catch (error) {
    reply({ error: { message: (error as Error).message } })
  }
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
    const missing = !!error && /not found|forbidden|not allowed/i.test(error)
    setStatus({ state: missing ? 'not-installed' : 'disconnected', agents: 0, error })
  })
  const ws = await db.workspaces.get(await getActiveWorkspaceId()).catch(() => undefined)
  p.postMessage({
    type: 'hello',
    version: chrome.runtime.getManifest().version,
    id: chrome.runtime.id,
    workspace: ws?.name ?? null,
    tools: toolList(getTools()),
  })
  // If the helper is missing, onDisconnect fires right away; otherwise we're up.
  setTimeout(() => { if (port === p) setStatus({ state: 'ready', error: null }) }, 300)
}
