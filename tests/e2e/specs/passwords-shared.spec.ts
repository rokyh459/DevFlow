import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { EXTENSION, expect, extensionIdOf, launch, remove, signIn, test } from '../support/fixtures'
import { shot } from '../support/local'
import { go, MASTER, setUp } from '../support/passwords'

/** A project's credentials through the real helper: the background worker has no key, and borrows one from the open page. */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')

interface Answer { id: number; result: { content: { text: string }[] } }
async function connect(env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [BIN], { env, stdio: ['pipe', 'pipe', 'inherit'] }), pending = new Map<number, (m: Answer) => void>()
  let buf = '', id = 0
  child.stdout.on('data', d => {
    const lines = (buf + d).split('\n')
    buf = lines.pop()!
    for (const m of lines.filter(Boolean).map(l => JSON.parse(l) as Answer)) { pending.get(m.id)?.(m); pending.delete(m.id) }
  })
  const request = (method: string, params: object) => new Promise<Answer>(ok => { pending.set(++id, ok); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`) })
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } })
  return { child, say: async (name: string, args: object) => (await request('tools/call', { name, arguments: args })).result.content[0].text }
}

test.skip(process.platform === 'win32', 'the manifest goes in the registry on Windows')
test('agents use a project’s credentials only as far as the person allows, and only while they are unlocked', async ({ github }) => {
  void github
  test.setTimeout(120_000)
  const home = mkdtempSync(join(tmpdir(), 'dfh-')), profile = mkdtempSync(join(tmpdir(), 'devflow-shared-e2e-')), env = { ...process.env, DEVFLOW_HOME: home } as Record<string, string>
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  const context = await launch(profile, env)
  context.setDefaultTimeout(15_000)
  const agent = await connect(env)
  try {
    const page = await context.newPage(), window = (name: string) => page.getByRole('dialog', { name })
    await signIn(page, await extensionIdOf(context))
    await expect.poll(() => agent.say('project_create', { name: 'Shop', key: 'SHOP' }), { timeout: 20_000 }).toContain('SHOP')
    await go(page, 'projects')
    await page.locator('.page').getByRole('link', { name: 'Shop' }).first().click()
    await expect(page).toHaveURL(/#\/projects\/\w+/)
    const project = new URL(page.url()).hash.split('/')[2], read = (more = {}) => agent.say('credentials', { projectId: 'SHOP', ...more })
    await setUp(page)
    await go(page, `projects/${project}/deployments?env=development`)
    const share = page.getByRole('switch', { name: 'Agents can use these' }), ask = window('Let agents use these')
    const write = (...changes: object[]) => agent.say('credentials_write', { projectId: 'SHOP', changes })
    const allow = async () => { await ask.getByLabel('Master password').fill(MASTER); await ask.getByRole('button', { name: 'Go on' }).click() }
    // Also before there is anything.
    await expect(page.getByText('No credentials yet')).toBeVisible()
    await expect(share).not.toBeChecked()
    expect(await read()).toContain('doesn’t share')
    const may = page.getByRole('button', { name: 'What agents can do' }), can = page.getByRole('dialog', { name: 'What agents can do' })
    // What it says changes, and nothing moves.
    const placeOf = (part: typeof may) => part.evaluate((e: HTMLElement) => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight])
    const places = async () => [await placeOf(share), await placeOf(may)]
    await expect(may).toHaveText('None')
    const off = await places()
    // Cancelled, it stays off.
    await share.click()
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(ask).toHaveCount(0)
    await expect(share).not.toBeChecked()
    await share.click()
    await allow()
    await expect(share).toBeChecked()
    await expect(may).toHaveText('All')
    expect(await places()).toEqual(off)
    await shot(page, 'shared-empty')

    // What the background worker writes shows on the open page.
    expect(await write({ do: 'add', name: 'STRIPE_KEY', value: 'sk_test_0' }, { do: 'add', name: 'OLD', value: 'x' })).toContain('add OLD')
    await expect(page.getByTestId('key-row')).toHaveCount(2)
    expect(await write({ do: 'change', name: 'STRIPE_KEY', value: 'sk_test_1' }, { do: 'delete', name: 'OLD' })).toContain('delete OLD')
    await expect(page.getByTestId('key-row')).toHaveCount(1)

    const all = await places()
    await may.click()
    await can.getByRole('switch', { name: 'Delete' }).click()
    await expect(can.getByRole('switch', { name: 'Delete' })).not.toBeChecked()
    await expect(may).toHaveText('3 of 4')
    expect(await places()).toEqual(all)
    await shot(page, 'shared')
    expect(await write({ do: 'delete', name: 'STRIPE_KEY' })).toContain('doesn’t let agents delete')
    // Allowing more asks for the master password.
    await can.getByRole('switch', { name: 'Delete' }).click()
    await allow()
    await expect(may).toHaveText('All')

    const list = await read()
    expect(list).toContain('STRIPE_KEY')
    expect(list).not.toContain('sk_test_1')
    expect(await read({ names: ['STRIPE_KEY'] })).toContain('sk_test_1')

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.keyboard.press('Alt+l')
    await expect(page.getByText('Locked', { exact: true })).toBeVisible()
    expect(await read({ names: ['STRIPE_KEY'] })).toContain('locked')

    await page.getByRole('button', { name: 'Unlock' }).click()
    await window('Unlock Passwords').getByLabel('Master password').fill(MASTER)
    await window('Unlock Passwords').getByRole('button', { name: 'Unlock' }).click()
    await share.click()
    await expect(share).not.toBeChecked()
    expect(await read({ names: ['STRIPE_KEY'] })).toContain('doesn’t share')
  } finally {
    agent.child.kill()
    await context.close()
    await remove(home); await remove(profile)
  }
})
