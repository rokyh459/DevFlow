import { agentTools, runTool, toolList, type AgentTool } from '@devflow/core/agent/tools'
import { askHelperWith } from '@devflow/core/databases/client'
import { STATUS_KEY, type BridgeStatus, type ConnectedAgent } from '@devflow/core/agent/bridge'
import { backend, worker } from '@devflow/backend'
import { addModuleTools } from '@devflow/modules/system/agent'
import { openPage } from '@devflow/core/pages'
import { homeWorkspace, withWorkspace } from '@devflow/core/workspace/scope'
import { isOn, loadFlags } from '@devflow/core/modules/flags'
import { getWorkspace, listWorkspaces } from '@devflow/core/workspace/registry'

/**
 * The extension's end of the MCP connection. DevFlow opens a native-messaging port to the helper
 * ("com.devflow.mcp", installed by `npx devflow-chrome-mcp install`); the helper relays tool calls from
 * agents, and they run here in the service worker, so no DevFlow tab has to be open. An open native port
 * also keeps the worker alive.
 */
export const HOST_NAME = 'com.devflow.mcp'

/** Agents reach DevFlow through Chrome's helper. The desktop app starts one of its own, only for the Databases pages and when they ask. */
const forAgents = typeof chrome.runtime.connectNative === 'function'
const connectHelper = (chrome.runtime as unknown as { connectHelper?: () => chrome.runtime.Port }).connectHelper

let port: chrome.runtime.Port | null = null
let tools: AgentTool[] | null = null
let status: BridgeStatus = { state: 'connecting', agents: 0, connected: [], error: null, lastTool: null, lastCallAt: null, extensionId: chrome.runtime.id }

const setStatus = (patch: Partial<BridgeStatus>) => {
  status = { ...status, ...patch }
  if (forAgents) chrome.storage.local.set({ [STATUS_KEY]: status })
}

/** What agents are offered: read anew, as the worker may have only just started and know nothing of what is off. */
const offered = () => withWorkspace(homeWorkspace(), async () => { await loadFlags(); return isOn('agents') ? toolList(getTools()) : [] })
const agentsOn = () => withWorkspace(homeWorkspace(), async () => { await loadFlags(); return isOn('agents') })
const getTools = () => (tools ??= agentTools({ openPage: page => { openPage(page) }, sync: () => worker.sync(), addTools: addModuleTools, db: dbRequest }))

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

type FromHelper =
  | { type: 'part'; id: string; index: number; count: number; data: string }
  | { type: 'clients'; count: number; clients?: ConnectedAgent[] }
  | { type: 'db-result'; id: string | number; ok: boolean; result?: unknown; error?: string }
  | { type: 'request'; id: string | number; method: string; params?: { name?: string; arguments?: unknown }; client?: { name?: string; session?: string; version?: string } }

async function onMessage(message: FromHelper | undefined): Promise<unknown> {
  if (message?.type === 'part') {
    const whole = joinPart(message)
    return whole ? onMessage(whole) : undefined
  }
  if (message?.type === 'clients') {
    const before = new Map(status.connected?.map(a => [a.id, a]))
    const now: ConnectedAgent[] = Array.isArray(message.clients) ? message.clients : []
    setStatus({ agents: message.count, connected: now.map(a => ({ ...before.get(a.id), ...a, name: a.name || before.get(a.id)?.name || '', version: a.version || before.get(a.id)?.version || '' })) })
    return
  }
  if (message?.type === 'db-result') {
    const waiting = pendingDb.get(String(message.id))
    if (!waiting) return
    pendingDb.delete(String(message.id))
    clearTimeout(waiting.timer)
    if (message.ok) waiting.resolve(message.result)
    else waiting.reject(new DbFailure(message.error ?? 'The helper could not do that.', 'failed'))
    return
  }
  if (message?.type !== 'request') return
  const reply = (body: object) => port?.postMessage({ type: 'response', id: message.id, ...body })
  try {
    if (message.method === 'tools/list') return reply({ result: { tools: await offered() } })
    if (message.method === 'tools/call') {
      const { name, arguments: args } = message.params ?? {}
      // Agents work in the workspace open in DevFlow.
      let result = await withWorkspace(homeWorkspace(), async () => {
        await loadFlags()
        if (!isOn('agents')) return { content: [{ type: 'text', text: 'The person has turned AI agents off in this DevFlow workspace. They can turn them on again in Settings, Modules.' }], isError: true }
        if (!(await backend.account())) return { content: [{ type: 'text', text: 'Nobody is signed in to this DevFlow workspace. Ask the person to open DevFlow and sign in with GitHub.' }], isError: true }
        const agent = { name: String(message.client?.name || 'Agent').slice(0, 40), session: message.client?.session ? String(message.client.session) : null }
        const used = { lastTool: String(name), lastCallAt: new Date().toISOString() }
        const from = String(message.id).split(':')[0]
        setStatus({ ...used, connected: status.connected?.map(a => (a.id === from ? { ...a, ...used, name: a.name || agent.name, version: a.version || String(message.client?.version ?? '').slice(0, 20) } : a)) })
        return runTool(getTools(), String(name), args, agent)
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

/* ── The Databases page: the helper opens the connections, since an extension can't ── */

/** Why a database request failed: `no-helper` (not installed, or no native messaging here), `old-helper` (installed before databases), `failed` (the server said no). */
export class DbFailure extends Error {
  constructor(message: string, readonly code: 'no-helper' | 'old-helper' | 'failed') { super(message) }
}
const pendingDb = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()
let nextDb = 1
/** These take as long as there is data. */
const LONG = new Set(['backup', 'restore', 'insertMany', 's3.copy', 's3.delete', 's3.deleteBucket', 's3.usage'])
const UPDATE = 'Run its installer once more; from then on it updates itself with DevFlow.'

/** What a helper says to a request it doesn't have. */
const TOO_OLD = /older than DevFlow|Unknown database request/
/** Not again for this long: a helper that can't update itself would be restarted for every request. */
const RENEW_EVERY = 600_000
let renewedAt = -Infinity, renewing: Promise<boolean> | null = null
/**
 * DevFlow's files can be newer than the helper that runs: it is started again, and updates itself as it starts. Not while
 * it works on something else, which would be lost.
 */
function renewHelper(): Promise<boolean> {
  return renewing ??= (async () => {
    if (performance.now() - renewedAt < RENEW_EVERY) return false
    for (let i = 0; pendingDb.size && i < 20; i++) await new Promise(r => setTimeout(r, 100))
    if (pendingDb.size) return false
    renewedAt = performance.now()
    port?.disconnect()
    port = null
    await connectBridge(true)
    return !!port
  })().finally(() => { renewing = null })
}

/** Sends one request to the helper and waits for its answer. One that is too old for it is brought up to date first. */
export async function dbRequest(request: { op: string } & Record<string, unknown>): Promise<unknown> {
  if (renewing) await renewing
  const before = renewedAt
  try { return await sendOnce(request) } catch (e) {
    // Another request may have had it renewed meanwhile.
    if (!TOO_OLD.test((e as Error).message) || !(renewedAt !== before || await renewHelper())) throw e
    return sendOnce(request)
  }
}

/** What DevFlow's own code asks, in a page or here. `fresh` connects again first: the helper was just installed or updated. */
export async function askHelper(request: Parameters<typeof dbRequest>[0], fresh = false) {
  if (request?.op === 'ping' && fresh) await reconnectBridge()
  return dbRequest(request)
}
askHelperWith(askHelper)

/** A helper from before databases never answers, so a ping waits only a few seconds. */
async function sendOnce(request: { op: string } & Record<string, unknown>): Promise<unknown> {
  if (!port) await connectBridge(true)
  // A helper that isn't installed disconnects right away.
  if (port && status.state === 'connecting') await new Promise(r => setTimeout(r, 350))
  const p = port
  if (!p) {
    throw new DbFailure('DevFlow’s helper isn’t installed on this computer.', 'no-helper')
  }
  const id = `db${nextDb++}`
  const ms = request.op === 'ping' ? 4000 : request.op === 'docker' ? 70_000 : LONG.has(request.op) ? 900_000 : 130_000
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingDb.delete(id)
      reject(request.op === 'ping' ? new DbFailure(`The helper on this computer is too old for databases. ${UPDATE}`, 'old-helper') : new DbFailure('The helper didn’t answer in time.', 'failed'))
    }, ms)
    pendingDb.set(id, { resolve, reject, timer })
    // The message's own `type` and `id` would hide the request's (a kind of Redis key, a file's type, a connection to close): those go beside them.
    const own = Object.fromEntries(['type', 'id'].filter(k => request[k] !== undefined).map(k => [k, request[k]]))
    try { p.postMessage({ ...request, own, type: 'db', id }) } catch (error) { clearTimeout(timer); pendingDb.delete(id); reject(new DbFailure(/disconnected port/i.test((error as Error).message) ? 'DevFlow’s helper stopped answering.' : (error as Error).message, 'no-helper')) }
  })
}

function dropPendingDb(error: string | null) {
  for (const [id, waiting] of pendingDb) {
    clearTimeout(waiting.timer)
    waiting.reject(new DbFailure(error && /not found|forbidden|not allowed/i.test(error) ? 'DevFlow’s helper isn’t installed on this computer.' : 'The helper stopped. Try again.', 'no-helper'))
    pendingDb.delete(id)
  }
}

/** Connect again, so the helper learns that someone signed in or out. */
export async function reconnectBridge() {
  port?.disconnect()
  port = null
  await connectBridge()
}

/** Connect to the helper if it's installed. Safe to call often: does nothing while connected, or while agents are off and nothing else needs it. */
export async function connectBridge(forDatabases = false) {
  if (port || (!forDatabases && !(await agentsOn()))) return
  // Another call may have connected while that was read.
  if (port) return
  if (!forAgents && !(connectHelper && forDatabases)) {
    // Settings → AI agents says so; the Databases pages find out for themselves.
    chrome.storage.local.set({ [STATUS_KEY]: { ...status, state: 'not-installed', error: 'This browser does not support native messaging.' } })
    return
  }
  setStatus({ state: 'connecting', error: null })
  let p: chrome.runtime.Port
  try {
    p = forAgents ? chrome.runtime.connectNative(HOST_NAME) : connectHelper!()
  } catch (error) {
    return setStatus({ state: 'not-installed', error: (error as Error).message })
  }
  port = p
  p.onMessage.addListener(m => { onMessage(m) })
  p.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError?.message ?? null
    if (port === p) port = null
    parts.clear()
    dropPendingDb(error)
    const missing = !!error && /not found|forbidden|not allowed/i.test(error)
    setStatus({ state: missing ? 'not-installed' : 'disconnected', agents: 0, connected: [], error })
  })
  const auth = await backend.account(homeWorkspace())
  const ws = await getWorkspace(homeWorkspace())
  const many = (await listWorkspaces()).length > 1, tools = await offered()
  // Not installed: it was gone while that was read.
  if (port !== p) return
  p.postMessage({
    type: 'hello',
    version: chrome.runtime.getManifest().version,
    id: chrome.runtime.id,
    // The helper calls this field workspace; older versions show it as is.
    workspace: auth ? (many && ws ? `${ws.name} · @${auth.login}` : `@${auth.login}`) : null,
    tools,
  })
  // If the helper is missing, onDisconnect fires right away; otherwise we're up.
  setTimeout(() => { if (port === p) setStatus({ state: 'ready', error: null }) }, 300)
}
