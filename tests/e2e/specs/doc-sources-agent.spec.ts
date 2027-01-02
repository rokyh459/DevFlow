import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BIN, connect, idOf } from '../support/agents'
import { EXTENSION, expect, extensionIdOf, launch, remove, signIn, test } from '../support/fixtures'

/** An agent pulls a folder of docs onto the computer and keeps it in sync: the real helper, worker and files. */
test('an agent links a folder once the person allows it, pulls it, and it stays in sync', async ({ github }) => {
  test.skip(process.platform === 'win32', 'manifest goes in the registry on Windows')
  test.setTimeout(150_000)
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dfh-'))), profile = mkdtempSync(join(tmpdir(), 'devflow-mcp-e2e-')), env = { ...process.env, DEVFLOW_HOME: home } as Record<string, string>
  execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
  const context = await launch(profile, env), agent = await connect(env, 'claude-code')
  context.setDefaultTimeout(15_000)
  try {
    const page = await context.newPage(), extension = await extensionIdOf(context), at = join(home, 'workspace'), pdf = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)
    await signIn(page, extension)
    await expect.poll(async () => (await agent.raw('overview')).isError ?? false, { timeout: 20_000 }).toBe(false)
    const json = async (tool: string, args: object) => JSON.parse(await agent.call(tool, args))
    await agent.call('project_create', { name: 'Shop', key: 'SH' })
    const top = (await json('folder_create', { projectId: 'SH', name: 'workspace' })).result.id, sub = (await json('folder_create', { projectId: 'SH', name: 'api', parentId: top })).result.id
    await agent.call('doc_create', { projectId: 'SH', folderId: top, title: 'plan', body: 'one' })
    writeFileSync(join(home, 'scan.pdf'), pdf)
    const scan = (await json('doc_attach', { projectId: 'SH', folderId: sub, localPath: join(home, 'scan.pdf') })).result.id

    mkdirSync(at)
    const link = json('file_link', { id: top, path: at })
    await page.goto(`chrome-extension://${extension}/index.html#/approvals`)
    const card = page.getByRole('article', { name: 'Claude Code wants to change this computer' })
    await expect(card).toContainText(`Sync “workspace” with ${at}`)
    await expect(card.getByRole('button', { name: 'More ways to allow' })).toHaveCount(0)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: join(process.env.SHOTS_DIR, 'link-approval.png') })
    await card.getByRole('button', { name: 'Allow once' }).click()
    expect((await link).status).toBe('done')

    expect((await json('file_changes', { id: top, apply: 'all' })).applied).toHaveLength(2)
    expect(readFileSync(join(at, 'plan.md'), 'utf8')).toBe('one')
    expect(readFileSync(join(at, 'api/scan.pdf')).equals(Buffer.from(pdf))).toBe(true)

    // Both ways by itself from here on, while a page is open.
    await agent.call('file_sources', { id: top, autoApply: true, autoWrite: true, every: 5 })
    await page.goto(`chrome-extension://${extension}/index.html#/projects`)
    await agent.call('doc_create', { projectId: 'SH', folderId: sub, title: 'new', body: 'from DevFlow' })
    await expect.poll(() => existsSync(join(at, 'api/new.md')), { timeout: 60_000 }).toBe(true)
    writeFileSync(join(at, 'plan.md'), 'two')
    await expect.poll(async () => await agent.call('search', { text: 'two', types: ['doc'] }), { timeout: 60_000 }).toContain('plan')

    // Elsewhere on the disk the person says no.
    const save = json('doc_file', { id: scan, saveTo: join(home, 'out/scan.pdf') })
    await page.goto(`chrome-extension://${extension}/index.html#/approvals`)
    await page.getByRole('article').getByRole('button', { name: 'Deny' }).click()
    expect((await save).status).toBe('denied')
    expect(existsSync(join(home, 'out'))).toBe(false)
    expect(await agent.call('guide', { topic: 'files' })).toContain('file_link')
  } finally {
    agent.child.kill()
    await context.close()
    await remove(home); await remove(profile)
  }
})
