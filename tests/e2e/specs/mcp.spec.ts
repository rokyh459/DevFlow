import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BIN, connect, idOf } from '../support/agents'
import { EXTENSION, expect, extensionIdOf, launch, signIn, test, remove } from '../support/fixtures'

/** The real thing: the native helper in a throwaway profile, and two agents talking to DevFlow through it. */
test('agents plan, work, hand off, and ask before touching GitHub', async ({ github }) => {
  test.skip(process.platform === 'win32', 'manifest goes in the registry on Windows')
  test.setTimeout(120_000)
  const home = mkdtempSync(join(tmpdir(), 'dfh-')), profile = mkdtempSync(join(tmpdir(), 'devflow-mcp-e2e-'))
  const env = { ...process.env, DEVFLOW_HOME: home } as Record<string, string>
  // --no-claude: nothing outside these two folders is touched.
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const context = await launch(profile, env)
  context.setDefaultTimeout(15_000)
  const one = await connect(env, 'claude-code')
  const two = await connect(env, 'codex')
  try {
    const page = await context.newPage()
    const extension = await extensionIdOf(context)
    await signIn(page, extension)
    await expect.poll(async () => (await one.raw('overview')).isError ?? false, { timeout: 20_000 }).toBe(false)

    const tools = (await one.request('tools/list')).result.tools.map((t: any) => t.name)
    expect(tools).toEqual(expect.arrayContaining(['overview', 'roadmap_apply', 'task_start', 'task_handoff', 'repo_write', 'approval_wait', 'guide']))
    expect(tools.filter((t: string) => /approve|allow|grant/.test(t))).toEqual([])

    // One plans and starts; the app shows it under the agent's name.
    await one.call('project_create', { name: 'Shop', goal: 'Sell things', repo: 'octo/shop' })
    const ids = () => page.evaluate(() => new Promise<{ project: string; tasks: any[]; approvals: any[] }>(ok => {
      const open = indexedDB.open('devflow-v3')
      open.onsuccess = () => {
        const t = open.result.transaction(['projects', 'tasks', 'approvals'])
        const p = t.objectStore('projects').getAll(), k = t.objectStore('tasks').getAll(), a = t.objectStore('approvals').getAll()
        t.oncomplete = () => ok({ project: p.result[0].id, tasks: k.result, approvals: a.result })
      }
    }))
    const { project } = await ids()
    await one.call('roadmap_apply', { projectId: project, phases: [{ title: 'Build', milestones: [{ title: 'Checkout', finishLine: 'A card is charged', tasks: [{ title: 'Card payments' }] }] }] })
    const task = (await ids()).tasks[0].id
    await one.call('task_start', { id: task })
    await page.goto(`chrome-extension://${extension}/index.html#/projects/${project}/tasks?task=${task}`)
    await expect(page.getByText(/is working on this/)).toBeVisible()

    // Two can't take it while one has it; after the handoff it gets what one left.
    expect((await two.raw('task_start', { id: task })).isError).toBe(true)
    await one.call('task_handoff', { id: task, done: 'Charging works in test mode', next: 'Handle declined cards' })
    expect(await two.call('task_start', { id: task })).toContain('Handle declined cards')

    // The task lies over the page: out of the way, for the buttons under it.
    await page.getByRole('complementary', { name: 'Task details' }).getByRole('button', { name: 'Close' }).click()

    // Denied: nothing happens on GitHub.
    const write = (title: string) => two.call('repo_write', { changes: [{ action: 'issue.open', input: { projectId: project, title } }] })
    const denied = write('Refunds')
    await page.goto(`chrome-extension://${extension}/index.html#/approvals`)
    await page.getByRole('button', { name: 'Deny' }).click()
    expect(await denied).toContain('denied')
    expect(github.repo('octo/shop').issues).toHaveLength(0)

    // Allowed: it happens, once.
    const allowed = write('Refunds')
    await page.getByRole('button', { name: 'Allow once' }).click()
    expect(await allowed).not.toContain('denied')
    expect(github.repo('octo/shop').issues.map(i => i.title)).toEqual(['Refunds'])

    // "Once" meant once: the next one asks again.
    const again = write('Gift cards')
    await expect(page.getByRole('button', { name: 'Deny' })).toBeVisible()
    await page.getByRole('button', { name: 'Deny' }).click()
    await again
    expect(github.repo('octo/shop').issues).toHaveLength(1)
  } finally {
    one.child.kill(); two.child.kill()
    await context.close()
    await remove(home); await remove(profile)
  }
})
