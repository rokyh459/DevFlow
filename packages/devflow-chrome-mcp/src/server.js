import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import net from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { line, lineReader } from './framing.js'
import { withLocalFiles } from './localFiles.js'
import { projectSkills } from './projectSkills.js'
import { home, socketPath } from './paths.js'
import { VERSION } from './version.js'

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05']
const CALL_TIMEOUT_MS = 60_000

const NOT_CONNECTED = [
  'DevFlow is not reachable right now.',
  'Make sure Chrome is open with the DevFlow extension enabled.',
  'If it is, run `npx devflow-chrome-mcp status` in a terminal to see what is missing, then',
  '`npx devflow-chrome-mcp install`. DevFlow connects within a minute, or at once with Check again in DevFlow → Settings → AI agents.',
].join(' ')

/** The one tool answered here rather than by DevFlow: whether DevFlow is reachable, and how to fix it. */
const STATUS_TOOL = {
  name: 'status',
  title: 'DevFlow connection status',
  description: 'Check whether DevFlow (the Chrome extension) is reachable, and how to fix it if not. Only for when another DevFlow tool fails.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}

/** "claude-code" → "Claude Code". The name is the agent's own word for itself; DevFlow shows it as that. */
export function agentName(info) {
  const raw = String(info?.title ?? info?.name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 40)
  const known = { 'claude-code': 'Claude Code', 'claude-ai': 'Claude', 'codex-mcp-client': 'Codex', 'cursor-vscode': 'Cursor', cursor: 'Cursor' }
  return known[raw.toLowerCase()] ?? (raw || 'Agent')
}

/**
 * The MCP server an AI agent starts (stdio). It connects to the helper Chrome runs for DevFlow and
 * forwards tool listing and calls. It keeps working while Chrome is closed: tools are listed from the last
 * known set, calls explain how to get connected, and it reconnects on its own when Chrome starts.
 */
export function runServer() {
  const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)
  const log = msg => process.stderr.write(`[devflow-mcp] ${msg}\n`)

  let socket = null
  let extension = null
  let initialized = false
  let nextId = 1
  // Who is asking. One server process is one agent session, so a claim on a task can tell sessions apart.
  const client = { name: 'Agent', version: '', session: randomUUID() }
  const waiting = new Map()
  // Tells the helper who this is, so DevFlow can list its agents before they ask for anything. The folder's name tells two of one kind apart.
  const folder = [path.parse(process.cwd()).root, homedir()].includes(process.cwd()) ? '' : path.basename(process.cwd())
  let introduced = false
  const introduce = () => { if (introduced) socket?.write(line({ type: 'agent', name: client.name, version: client.version, folder })) }

  const cachedTools = () => {
    try { return JSON.parse(readFileSync(path.join(home(), 'tools.json'), 'utf8')) } catch { return [] }
  }
  // The list the agent has. A new one makes it read every tool again and drops what its model had cached, so it is told
  // only when the tools are really others, not each time Chrome starts, stops or restarts the helper.
  let listed = null
  const toolsChanged = () => {
    if (!initialized || listed === JSON.stringify(cachedTools())) return
    send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
  }

  function connect() {
    const s = net.createConnection(socketPath())
    s.on('connect', () => { socket = s; introduce() })
    s.on('data', lineReader(message => {
      if (message.type === 'event' && message.event === 'connected') { extension = message.extension; toolsChanged() }
      if (message.type === 'event' && message.event === 'disconnected') { extension = null }
      if (message.type === 'response' && waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id) }
    }))
    s.on('close', () => {
      socket = null; extension = null
      for (const [id, resolve] of waiting) { resolve({ error: { message: NOT_CONNECTED } }); waiting.delete(id) }
      setTimeout(connect, 1500)
    })
    s.on('error', () => { /* close follows; retry there */ })
  }
  connect()

  const ask = (method, params) => new Promise(resolve => {
    if (!socket || !extension) return resolve({ error: { message: NOT_CONNECTED } })
    const id = String(nextId++)
    const timer = setTimeout(() => { waiting.delete(id); resolve({ error: { message: 'DevFlow did not answer in time.' } }) }, CALL_TIMEOUT_MS)
    waiting.set(id, r => { clearTimeout(timer); resolve(r) })
    socket.write(line({ type: 'request', id, method, params, client }))
  })

  async function handle(request) {
    const { id, method, params } = request
    const reply = result => id !== undefined && send({ jsonrpc: '2.0', id, result })
    const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } })

    switch (method) {
      case 'initialize': {
        const asked = params?.protocolVersion
        client.name = agentName(params?.clientInfo)
        client.version = String(params?.clientInfo?.version ?? '').slice(0, 20)
        introduced = true
        introduce()
        reply({
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'devflow', title: 'DevFlow', version: VERSION },
          // Every agent carries this along in every session: only what no tool says itself.
          instructions: 'DevFlow is where the user plans and tracks their projects: roadmaps, tasks, notes, docs and each project’s GitHub repo. '
            + 'Start with `overview`; in a git repo pass its remote URL as `repo`. `task_start` gives a task with all it needs, `task_log` records progress, `task_finish` or `task_handoff` ends your turn on it. '
            + 'If a simple thing in DevFlow took several rounds, finish it, then read `guide({ topic: "suggestions" })` and suggest how to make it better. '
            + 'Projects and tasks go by key (DF, DF-12) wherever an id goes. A list may come as { cols, rows }: a row for each item, null for what it lacks. '
            + 'Read `guide` before writing a doc or a roadmap. `undo` takes back changes inside DevFlow. Changes to GitHub (`repo_write`) and Google (`gmail_write`, `sheets_write` …) wait for the user; if one is denied, do not make it another way. '
            + 'To upload a file on this computer pass its `localPath`, not its contents. '
            + '`skills` lists the person’s own skills, and `skill_project` puts one into the project you work in. '
            + 'Ask only for what you need (find, limit, path), send related changes in one call, and don’t read back what a tool says is done.',
        })
        return
      }
      case 'notifications/initialized': initialized = true; return
      case 'ping': reply({}); return
      case 'tools/list': {
        const live = extension ? await ask('tools/list', {}) : null
        const tools = live?.result?.tools ?? cachedTools()
        listed = JSON.stringify(tools)
        reply({ tools: [STATUS_TOOL, ...tools] })
        return
      }
      case 'tools/call': {
        if (params?.name === 'status') {
          const text = extension
            ? `Connected to DevFlow ${extension.version} (extension ${extension.id})${extension.workspace ? `, signed in as ${extension.workspace}` : ', but nobody is signed in: open DevFlow and sign in with GitHub'}.`
            : `${NOT_CONNECTED}${socket ? ' (The Chrome helper is running but DevFlow has not said hello yet.)' : ' (The Chrome helper is not running: Chrome is closed, DevFlow is disabled, or setup is incomplete.)'}`
          reply({ content: [{ type: 'text', text }], isError: !extension })
          return
        }
        if (params?.name === 'skill_project') {
          const call = async (name, args) => {
            const r = await ask('tools/call', { name, arguments: args })
            if (r.error) throw new Error(r.error.message)
            return r.result
          }
          try { reply(await projectSkills(params.arguments, call)) } catch (error) { reply({ content: [{ type: 'text', text: error.message }], isError: true }) }
          return
        }
        let call
        try { call = withLocalFiles(params) } catch (error) { reply({ content: [{ type: 'text', text: error.message }], isError: true }); return }
        const r = await ask('tools/call', call)
        if (r.error) reply({ content: [{ type: 'text', text: r.error.message }], isError: true })
        else reply(r.result)
        return
      }
      default:
        if (method?.startsWith('notifications/')) return
        fail(-32601, `Method not found: ${method}`)
    }
  }

  createInterface({ input: process.stdin }).on('line', text => {
    let request
    try { request = JSON.parse(text) } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
    handle(request).catch(error => log(error.stack ?? String(error)))
  })
  process.stdin.on('end', () => process.exit(0))
}
