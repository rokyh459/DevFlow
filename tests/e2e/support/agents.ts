import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

export const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')

/** Chrome derives an unpacked extension's id from its folder. */
export const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')

/** An agent: the real MCP server, started as an agent starts it. */
export async function connect(env: NodeJS.ProcessEnv, name: string) {
  const child = spawn(process.execPath, [BIN], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  const pending = new Map<number, (m: any) => void>()
  let buf = '', id = 0
  child.stdout.on('data', d => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)
      pending.get(m.id)?.(m); pending.delete(m.id)
    }
  })
  const request = (method: string, params: object = {}): Promise<any> => new Promise(ok => {
    pending.set(++id, ok)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1' } })
  const raw = async (tool: string, args: object = {}) => (await request('tools/call', { name: tool, arguments: args })).result
  const call = async (tool: string, args: object = {}) => {
    const r = await raw(tool, args)
    if (r.isError) throw new Error(`${tool}: ${r.content[0].text}`)
    return r.content[0].text as string
  }
  return { child, request, raw, call }
}
