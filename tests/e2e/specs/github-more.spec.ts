import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'
import { mkdirSync } from 'node:fs'

const OUT = process.env.OUT
/** Photographs, wide and narrow, only when asked for (OUT=<folder>). */
const shot = async (app: Page, name: string) => {
  if (!OUT) return
  mkdirSync(OUT, { recursive: true })
  if (process.env.DARK) await app.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  for (const [n, width] of [['wide', 1280], ['narrow', 390]] as const) { await app.setViewportSize({ width, height: 800 }); await app.waitForTimeout(500); await app.screenshot({ path: `${OUT}/${name}-${n}.png` }) }
  await app.setViewportSize({ width: 1280, height: 800 })
}
const go = (app: Page, to: string) => app.evaluate(to => { location.hash = to }, to)
const now = new Date().toISOString()
const note = (id: string, title: string, reason: string, type = 'PullRequest', repo = 'ana/shop') => ({ id, unread: true, reason, updated_at: now, repository: { full_name: repo }, subject: { title, type, url: `https://api.github.com/repos/${repo}/pulls/${id}` } })
const item = (number: number, title: string, pull: boolean, repo = 'ana/shop') => ({ number, title, state: 'open', ...(pull ? { pull_request: {} } : {}), repository_url: `https://api.github.com/repos/${repo}`, user: { login: 'ana' }, labels: [{ name: 'bug', color: 'd73a4a' }], comments: 2, html_url: 'https://github.com', updated_at: now })

test('notifications, work in every repo, search and a board', async ({ app, github }) => {
  Object.assign(github.me, {
    notifications: [note('7', 'Keep the cart when signing in', 'review_requested'), note('8', 'Payments fail in Safari', 'mention', 'Issue'), note('9', 'CI failed on main', 'ci_activity', 'CheckSuite')],
    found: { issues: [item(7, 'Keep the cart when signing in', true), item(12, 'Round prices the same way everywhere', true, 'octo/relay')], repositories: [{ full_name: 'golang/go', description: 'The Go programming language', language: 'Go', stargazers_count: 120000, html_url: 'https://github.com', pushed_at: now }],
      code: [{ path: 'src/cart/total.ts', html_url: 'https://github.com', repository: { full_name: 'ana/shop' }, text_matches: [{ fragment: 'export const total = (lines: Line[]) =>\n  lines.reduce((n, l) => n + l.price, 0)' }] }] },
    boards: [{ id: 'PVT_1', number: 1, title: 'Spring launch', shortDescription: 'What has to be in it', url: 'https://github.com', closed: false, public: false, updatedAt: now, items: { totalCount: 3 } }],
  })
  github.boards.PVT_1 = { title: 'Spring launch', items: [{ id: 'PVTI_a', title: 'Keep the cart when signing in', repo: 'ana/shop', number: 7, status: 'Todo' }, { id: 'PVTI_b', title: 'Write the announcement', status: 'In Progress', note: 'Ana writes' }, { id: 'PVTI_c', title: 'Choose a date', status: 'Done' }] }
  const nav = app.locator('[data-section="github"]')

  await nav.getByRole('link', { name: 'Notifications' }).click()
  await expect(app.locator('.acc-row')).toHaveCount(3)
  await shot(app, 'notifications')
  await app.getByRole('button', { name: 'Done with CI failed on main' }).click()
  await expect(app.locator('.acc-row')).toHaveCount(2)
  await expect.poll(() => github.me.notifications.map(n => n.id)).toEqual(['7', '8'])
  await app.getByRole('button', { name: 'More for Payments fail in Safari' }).click()
  await app.getByRole('menuitem', { name: /Mute this conversation/ }).click()
  await expect.poll(() => github.me.muted).toEqual(['8'])
  await app.getByRole('button', { name: 'Mark all read' }).click()
  await app.locator('.win-form, .modal, .win').getByRole('button', { name: 'Mark all read' }).click()
  await expect(app.getByText('You’re all caught up')).toBeVisible()

  await nav.getByRole('link', { name: 'Pull requests' }).click()
  await expect(app.locator('.acc-row')).toHaveCount(2)
  await app.getByRole('button', { name: 'Review requests' }).click()
  await expect.poll(() => github.me.searched.at(-1)).toContain('is:pr is:open archived:false review-requested:@me')
  await shot(app, 'pulls')

  await nav.getByRole('link', { name: 'Search GitHub' }).click()
  await app.getByRole('searchbox', { name: 'Search GitHub' }).fill('language:go')
  await app.getByRole('searchbox', { name: 'Search GitHub' }).press('Enter')
  await expect(app.locator('.acc-row').first()).toContainText('golang/go')
  await shot(app, 'search-repos')
  await app.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(app.locator('.acc-hit').first()).toContainText('lines.reduce')
  await shot(app, 'search-code')

  await nav.getByRole('link', { name: 'Project boards' }).click()
  await app.getByRole('button', { name: 'Open Spring launch' }).click()
  await expect(app.locator('.board-col')).toHaveCount(3)
  await shot(app, 'board')
  await app.getByRole('button', { name: 'Move Keep the cart when signing in' }).click()
  await app.getByRole('menuitemcheckbox', { name: 'Done' }).or(app.getByRole('menuitem', { name: 'Done' })).or(app.getByRole('menuitemradio', { name: 'Done' })).first().click()
  await expect(app.locator('.board-col').nth(2)).toContainText('Keep the cart')
  await expect.poll(() => github.boards.PVT_1.items[0].status).toBe('Done')
  await app.locator('.board-card', { hasText: 'Write the announcement' }).dragTo(app.locator('.board-col').nth(0))
  await expect.poll(() => github.boards.PVT_1.items[1].status).toBe('Todo')
  await app.locator('.board-col').nth(1).getByRole('button', { name: 'Add item' }).click()
  await app.getByLabel('What').fill('Tell the support team')
  await app.locator('.win-form').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(app.locator('.board-col').nth(1)).toContainText('Tell the support team')
})

test('a repo’s security alerts, discussions and settings', async ({ app, github }) => {
  github.addRepo('octo/shop', { files: { 'README.md': '# Shop' } })
  const side = github.more('octo/shop')
  side.people.push({ login: 'marisol-k', role_name: 'write' })
  side.alerts.dependabot = [{ number: 4, state: 'open', security_advisory: { severity: 'high', summary: 'Prototype pollution in deep merge' }, security_vulnerability: { vulnerable_version_range: '< 2.1.0', first_patched_version: { identifier: '2.1.0' } }, dependency: { package: { name: 'merge-deep' }, manifest_path: 'package-lock.json' }, html_url: '', created_at: now }]
  side.discussions = [{ number: 3, title: 'How do you run this behind a proxy?', body: 'It works at home, not at work.', category: 'Q&A', thread: [{ id: 'DC_1', body: 'Set `HTTPS_PROXY` first.' }] }]
  side.secrets = [{ name: 'DEPLOY_TOKEN', updated_at: now }]
  await go(app, '#/projects')
  await app.getByRole('button', { name: /New project/ }).first().click()
  await app.getByLabel('Name').first().fill('Shop')
  const repo = app.getByRole('combobox', { name: /repo/i }).or(app.getByLabel(/GitHub repo/i)).first()
  await repo.click()
  await app.getByText('octo/shop').first().click()
  await app.getByRole('button', { name: /Create project/ }).click()
  await expect.poll(() => app.evaluate(() => location.hash)).toMatch(/#\/projects\/\w+/)
  const project = (await app.evaluate(() => location.hash)).match(/#\/projects\/[^/?]+/)![0]

  await go(app, `${project}/github?show=security`)
  await expect(app.locator('.gh-row').first()).toContainText('Prototype pollution')
  await shot(app, 'security')
  await app.getByRole('button', { name: 'More for alert 4' }).click()
  await app.getByRole('menuitem', { name: 'Dismiss…' }).click()
  await app.locator('.win-form').getByRole('button', { name: 'Dismiss' }).click()
  await expect(app.getByText('No open alerts')).toBeVisible()
  expect(side.alerts.dependabot[0]).toMatchObject({ state: 'dismissed', dismissed_reason: 'tolerable_risk' })

  await go(app, `${project}/github?show=discussions`)
  await shot(app, 'discussions')
  await app.getByRole('button', { name: 'Open discussion How do you run this behind a proxy?' }).click()
  await app.getByRole('button', { name: 'Mark as answer' }).click()
  await expect.poll(() => side.discussions[0].thread[0].isAnswer).toBe(true)
  await app.getByRole('button', { name: 'Reply' }).first().click()
  await app.getByRole('textbox', { name: 'Reply' }).fill('That was it, thanks')
  await app.locator('.note-composer').getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(app.locator('.gh-reply')).toContainText('That was it')
  await shot(app, 'discussion')

  await go(app, `${project}/github?show=settings`)
  const section = (name: string) => app.getByRole('navigation', { name: 'Repo settings' }).getByRole('link', { name }).click()
  await app.getByRole('switch', { name: 'Wiki' }).waitFor()
  await shot(app, 'settings-general')
  await section('Access')
  await expect(app.locator('.gh-settings')).toContainText('marisol-k')
  await shot(app, 'settings')
  await section('Branch rules')
  await app.getByRole('button', { name: 'Protect', exact: true }).click()
  await app.getByLabel('Checks that must pass').fill('build')
  await shot(app, 'protect')
  await app.getByRole('button', { name: 'Protect branch' }).click()
  await expect.poll(() => side.rules.main).toMatchObject({ allow_force_pushes: false, allow_deletions: false, required_pull_request_reviews: null, required_status_checks: { checks: [{ context: 'build' }] } })
  await section('Access')
  await app.getByRole('button', { name: 'Invite' }).click()
  await app.getByLabel('GitHub username').fill('ana')
  await app.locator('.win-form').getByRole('button', { name: 'Invite' }).click()
  await expect(app.locator('.gh-settings')).toContainText('Invited')
  await section('Variables')
  await expect(app.locator('.win-form')).toHaveCount(0) // the invitation's window has closed
  await app.getByRole('button', { name: 'Add variable' }).click()
  await app.locator('.win-form').getByRole('textbox', { name: 'Name' }).fill('node version')
  await app.getByLabel('Value').fill('22')
  await app.locator('.win-form').getByRole('button', { name: 'Save' }).click()
  await expect(app.locator('.gh-settings')).toContainText('NODE_VERSION')
  await app.getByRole('button', { name: 'Delete DEPLOY_TOKEN' }).click()
  await app.locator('.win-form, .modal, .win').getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => side.secrets).toEqual([])
  await shot(app, 'settings-after')
})
