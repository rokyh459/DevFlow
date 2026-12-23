import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { EXTENSION, extensionIdOf, launch, signIn, test as base } from './fixtures'

/** A project without a repo, with the real helper and a home folder of its own. The editor is a script that writes down what it was given. */
const BIN = resolve('packages/devflow-chrome-mcp/bin/devflow-mcp.js')
const idOf = (path: string) => [...createHash('sha256').update(path).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('')

export const test = base.extend<{ home: string; page: Page }>({
  home: async ({}, use) => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'dff-')))
    mkdirSync(join(home, 'bin')); mkdirSync(join(home, 'code/shop'), { recursive: true }); mkdirSync(join(home, 'code/plain'))
    writeFileSync(join(home, 'bin/code'), `#!/bin/sh\necho "$PWD|$1" >> "${home}/opened"\n`); chmodSync(join(home, 'bin/code'), 0o755)
    await use(home)
    rmSync(home, { recursive: true, force: true })
  },
  page: async ({ github, home }, use) => {
    void github
    const profile = mkdtempSync(join(tmpdir(), 'devflow-folder-e2e-'))
    const env = { ...process.env, HOME: home, DEVFLOW_HOME: join(home, '.devflow'), PATH: `${join(home, 'bin')}:${process.env.PATH}`, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' } as Record<string, string>
    execFileSync(process.execPath, [BIN, 'install', '--extension-id', idOf(EXTENSION), '--dir', join(profile, 'NativeMessagingHosts'), '--no-claude'], { env, stdio: 'pipe' })
    const context = await launch(profile, env)
    context.setDefaultTimeout(15_000)
    const page = await context.newPage()
    await signIn(page, await extensionIdOf(context))
    await page.getByRole('button', { name: 'New project' }).first().click()
    const form = page.getByRole('dialog', { name: 'New project' })
    await form.getByRole('radio', { name: /No repo yet/ }).check()
    await form.getByLabel('Name').fill('Shop')
    await form.getByRole('button', { name: 'Create project' }).click()
    await page.getByRole('navigation', { name: 'Project' }).waitFor()
    await use(page)
    await context.close()
    rmSync(profile, { recursive: true, force: true })
  },
})
test.skip(process.platform === 'win32', 'the manifest goes in the registry on Windows')
const shots = process.env.SHOTS_DIR
/** Pictures for looking at, in light and dark, wide and narrow: only with SHOTS_DIR. */
export const shot = async (page: Page, name: string) => {
  if (!shots) return
  for (const theme of ['light', 'dark']) for (const [size, width] of [['wide', 1280], ['narrow', 390]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(shots, `${name}-${theme}-${size}.png`) })
  }
  await page.setViewportSize({ width: 1280, height: 860 })
}
