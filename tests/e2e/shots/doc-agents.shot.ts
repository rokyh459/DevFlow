import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { EXTENSION, expect, extensionIdOf, launch, signIn, test } from '../support/fixtures'

/** Not a test: an agent makes a diagram, the person moves it, the agent changes it. SHOTS=1 npx playwright test doc-agents */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
const OUT = 'build/test-results/doc-agents'

/** Chrome derives an unpacked extension's id from its folder. */
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')

async function connect(env: NodeJS.ProcessEnv, name: string) {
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

test('a diagram, by an agent and a person', async ({ github }) => {
  test.setTimeout(120_000)
  mkdirSync(OUT, { recursive: true })
  const home = mkdtempSync(join(tmpdir(), 'dfh-')), profile = mkdtempSync(join(tmpdir(), 'devflow-mcp-e2e-'))
  const env = { ...process.env, DEVFLOW_HOME: home } as Record<string, string>
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const context = await launch(profile, env), agent = await connect(env, 'claude-code')
  try {
    const page = await context.newPage()
    page.on('pageerror', e => console.log('PAGE ERROR', e.message))
    page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)) })
    await page.setViewportSize({ width: 1440, height: 1000 })
    const extension = await extensionIdOf(context)
    await signIn(page, extension)
    await expect.poll(async () => (await agent.raw('overview')).isError ?? false, { timeout: 20_000 }).toBe(false)
    const project = JSON.parse(await agent.call('project_create', { name: 'Shop', goal: 'Sell things' })).result.id
    const text = 'flowchart LR\n  A[Browser] --> B(API) -->|saves| C[(Database)]\n  B -.-> D{Online?}\n  C --> A\n  class B blue'
    const raw = await agent.call('doc_create', { projectId: project, title: 'How it fits', template: 'blank', body: `## Parts\n\n\`\`\`mermaid title="The parts"\n${text}\n\`\`\`\n\nAfter it.` })
    console.log('CREATED', raw)
    const id = JSON.parse(raw).result.id
    const read = async () => JSON.parse(await agent.call('get', { type: 'doc', id })).body as string
    const stored = () => page.evaluate(id => new Promise<string>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').get(id); q.onsuccess = () => ok(q.result.body) } }), id)
    const one = await read()
    console.log('READ', one, '\nSTORED', await stored())
    await page.goto(`chrome-extension://${extension}/index.html#/projects/${project}/docs/${id}`)
    const picture = page.locator('img.drawing')
    await picture.waitFor(); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/1-by-agent.png` })

    // The same text back: nothing changes.
    const src = await picture.getAttribute('src')
    await agent.call('doc_update', { id, body: one })
    console.log('unchanged:', src === await picture.getAttribute('src'))

    // The person moves a box and adds a sketch.
    await picture.click()
    const canvas = page.locator('.drawing-board canvas.interactive')
    await canvas.waitFor({ timeout: 20000 }); await page.waitForTimeout(1200)
    const at = (await canvas.boundingBox())!
    await page.locator('.drawing-board label[title^="Draw"]').click()
    await page.mouse.move(at.x + 450, at.y + 420); await page.mouse.down(); await page.mouse.move(at.x + 520, at.y + 380, { steps: 6 }); await page.mouse.move(at.x + 600, at.y + 430, { steps: 6 }); await page.mouse.up()
    await page.waitForTimeout(2200); await page.screenshot({ path: `${OUT}/2-person.png` })

    // Text from before the change that asks for something else is refused; the board takes a good one while it's open.
    const two = await read(); console.log('READ AGAIN', two)
    const edit = (b: string) => b.replace('Browser', 'Web app').replace('flowchart LR\n', 'flowchart LR\n  C --> E[Backups, kept for thirty days]\n').replace(/\n  B -\.-> D[^\n]*/, '').replace('class B blue', 'class B red')
    console.log('EDIT', await agent.call('doc_update', { id, body: edit(two) }))
    await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/3-agent-while-open.png` })
    const stale = await agent.raw('doc_update', { id, body: two.replace('Browser', 'Something else') })
    console.log('STALE', stale.isError, stale.content[0].text)
    await page.getByRole('button', { name: 'Done' }).click(); await picture.waitFor(); await page.waitForTimeout(600)
    await page.screenshot({ path: `${OUT}/4-after.png` })
    console.log('LAST', await read())
    // The other way: laid out afresh.
    await agent.call('doc_update', { id, body: (await read()).replace('flowchart LR', 'flowchart TD') }); await page.waitForTimeout(1200)
    await page.screenshot({ path: `${OUT}/5-turned.png` })
    console.log('docs in the project:', await page.evaluate(() => new Promise(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result.map((d: any) => d.title)) } })))
  } finally {
    agent.child.kill()
    await context.close()
    rmSync(home, { recursive: true, force: true }); rmSync(profile, { recursive: true, force: true })
  }
})
