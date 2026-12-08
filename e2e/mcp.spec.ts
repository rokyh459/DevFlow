import { chromium, expect, test } from '@playwright/test'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'

/**
 * The real thing: install the native helper into a throwaway profile, launch Chrome with DevFlow,
 * start the MCP server the way an agent would, and create + undo a task through it.
 */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')

function chromiumPath() {
  if (process.env.DEVFLOW_CHROMIUM) return process.env.DEVFLOW_CHROMIUM
  for (const rev of ['1255', '1248', '1243']) {
    const p = join(homedir(), `.cache/ms-playwright/chromium-${rev}/chrome-linux64/chrome`)
    if (existsSync(p)) return p
  }
  return undefined
}

function mcp(env: NodeJS.ProcessEnv) {
  const child: ChildProcess = spawn(process.execPath, [BIN], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  const pending = new Map<number, (m: any) => void>()
  let buf = '', id = 0
  child.stdout!.on('data', d => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1)
      if (pending.has(m.id)) { pending.get(m.id)!(m); pending.delete(m.id) }
    }
  })
  const request = (method: string, params: object = {}): Promise<any> => new Promise(ok => {
    const n = ++id
    pending.set(n, ok)
    child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`)
  })
  const call = async (name: string, args: object = {}) => (await request('tools/call', { name, arguments: args })).result
  return { child, request, call }
}

test('an agent controls DevFlow through the MCP helper', async () => {
  test.skip(process.platform === 'win32', 'manifest goes in the registry on Windows')
  const devflowHome = mkdtempSync(join(tmpdir(), 'dfh-'))
  const profile = mkdtempSync(join(tmpdir(), 'devflow-mcp-e2e-'))
  const env = { ...process.env, DEVFLOW_HOME: devflowHome }
  execFileSync(process.execPath, [BIN, 'install', '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })

  const ext = resolve('dist-extension')
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: chromiumPath(), headless: true, env: env as Record<string, string>,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  })
  const agent = mcp(env)
  try {
    let [worker] = context.serviceWorkers()
    worker ??= await context.waitForEvent('serviceworker')
    const page = await context.newPage()
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html#/settings`)

    const init = await agent.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } })
    expect(init.result.serverInfo.name).toBe('devflow')
    await expect.poll(async () => (await agent.call('status')).isError, { timeout: 15_000 }).toBe(false)

    // The settings panel sees the agent.
    await expect(page.getByText(/Connected · 1 agent/)).toBeVisible({ timeout: 10_000 })

    const tools = (await agent.request('tools/list')).result.tools.map((t: any) => t.name)
    expect(tools).toEqual(expect.arrayContaining(['status', 'overview', 'query', 'task_create', 'undo']))

    const created = await agent.call('task_create', { title: 'Made by an agent over MCP', priority: 'High' })
    expect(created.isError).toBeFalsy()
    const body = JSON.parse(created.content[0].text)
    await page.evaluate(() => { location.hash = '#/my-work' })
    const found = await agent.call('query', { type: 'task', search: 'over MCP' })
    expect(found.content[0].text).toContain('Made by an agent over MCP')
    await page.evaluate(() => { location.hash = '#/today' })
    await page.goto(page.url().replace(/#.*/, '#/activity'))
    await expect(page.getByText('Made by an agent over MCP').first()).toBeVisible()

    const undone = await agent.call('undo', { runId: body.runId })
    expect(undone.isError).toBeFalsy()
    const after = await agent.call('query', { type: 'task', search: 'over MCP' })
    expect(after.content[0].text).not.toContain('Made by an agent over MCP')
  } finally {
    agent.child.kill()
    await context.close()
    rmSync(devflowHome, { recursive: true, force: true })
  }
})
