import { mkdirSync } from 'node:fs'
import { test } from '../support/fixtures'
import { approval, seed } from '../support/seed'

/**
 * Not a test: every screen in both themes, for looking at. SHOTS=1 OUT=<dir> npx playwright test screens
 * THEMES=dark, SIZES=phone (full 1440, panel 420, phone 360: the narrowest side panel) and ONLY=name,… take fewer;
 * with SIZES the extra screens (new project, approvals, popup) are left out.
 */
const OUT = process.env.OUT ?? 'build/test-results/screens'

test('screens', async ({ blank: page, github, extensionId, context }) => {
  test.setTimeout(300_000)
  mkdirSync(OUT, { recursive: true })
  const { signIn } = await import('../support/fixtures')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  await page.getByRole('button', { name: 'Sign in with GitHub' }).waitFor()
  await page.screenshot({ path: `${OUT}/signin.png` })
  const { relay, retry } = await seed(github)
  github.addRepo('web-company/shop', { files: { 'README.md': '# Shop' } })
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const p = `projects/${relay.id}`
  const pin = (name: string, description: string, language: string, color: string, stars = 0) => ({ __typename: 'Repository', name, nameWithOwner: `octo/${name}`, description, url: `https://github.com/octo/${name}`, isPrivate: false, stargazerCount: stars, forkCount: 0, primaryLanguage: { name: language, color } })
  Object.assign(github.me, {
    profile: { bio: 'Builds small tools that stay out of the way.', location: 'Lisbon, Portugal', blog: 'octo.example.com', company: '@relay' }, socials: ['https://www.linkedin.com/in/octo'],
    status: { emoji: ':dart:', emojiHTML: '<div>🎯</div>', message: 'Shipping retries', indicatesLimitedAvailability: true }, starred: new Set(['golang/go', 'sqlite/sqlite']), orgs: [{ login: 'relay-labs', description: 'Webhooks that arrive' }],
    boards: [{ number: 1, title: 'Relay launch', shortDescription: 'What is left before 1.0', url: 'https://github.com/users/octo/projects/1', closed: false, public: false, updatedAt: new Date().toISOString(), items: { totalCount: 12 } }],
    pins: [pin('relay', 'Delivers webhooks, and tries again when the other side is down.', 'Go', '#00ADD8', 18), pin('glass-scroll', 'Glass overlay scrollbar for React, one component, translucent blurred thumb, zero layout width.', 'TypeScript', '#3178c6'), pin('dotfiles', 'A desktop built around coding agents.', 'Python', '#3572A5', 1)],
    gists: [{ id: 'g1', description: 'Backoff in five lines', public: false, html_url: 'https://gist.github.com/g1', updated_at: new Date().toISOString(), files: { 'backoff.ts': { filename: 'backoff.ts', language: 'TypeScript', size: 40, content: 'export const wait = n => 2 ** n' } } }],
  })
  await page.goto(`chrome-extension://${extensionId}/index.html#/${p}`)
  await page.waitForTimeout(1500)
  const docs = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } }))
  const ms = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('milestones').objectStore('milestones').getAll(); q.onsuccess = () => ok(q.result) } }))
  const doc = docs.find(d => d.title === 'How Relay works').id, csv = docs.find(d => d.format === 'file').id, md = docs.find(d => d.format === 'md').id
  const milestone = ms.find(m => m.title === 'Retries').id
  const screens: [string, string][] = [
    ['home', 'home'], ['inbox', 'inbox'], ['projects', 'projects'], ['overview', p], ['roadmap', `${p}/roadmap`], ['milestone', `${p}/roadmap?milestone=${milestone}`],
    ['tasks', `${p}/tasks`], ['task', `${p}/tasks?task=${retry.id}`], ['handoff', `${p}/handoff`], ['notes', `${p}/notes`], ['docs', `${p}/docs`], ['doc', `${p}/docs/${doc}`], ['doc-edit', `${p}/docs/${doc}?edit=1`], ['doc-csv', `${p}/docs/${csv}`], ['doc-md', `${p}/docs/${md}`],
    ['github', `${p}/github`], ['github-pr', `${p}/github?pr=3`], ['github-issues', `${p}/github?show=issues&issue=1`], ['github-commits', `${p}/github?show=commits`], ['github-branches', `${p}/github?show=branches`], ['github-releases', `${p}/github?show=releases`], ['github-pulls', `${p}/github?show=pulls`], ['github-readme', `${p}/github?show=readme`], ['github-code', `${p}/github?show=code`], ['github-file', `${p}/github?show=code&path=README.md`], ['github-actions', `${p}/github?show=actions`], ['github-insights', `${p}/github?show=insights`], ['activity', `${p}/activity`],
    ...['', 'repositories', 'stars', 'gists', 'projects', 'organizations', 'people', 'settings'].map((t): [string, string] => [`account${t && `-${t}`}`, `github${t && `/${t}`}`]),
    ['snippets', 'snippets'], ['skills', 'skills'], ['settings', 'settings'],
    ...['workspace', 'account', 'connections', 'notifications', 'routine', 'backup', 'storage', 'agents', 'statuses', 'appearance', 'data'].map((s): [string, string] => [`settings-${s}`, `settings/${s}`]), ['trash', 'trash'], ['add', 'add?url=https://github.com/octo/relay/issues/2'],
  ]
  const only = process.env.ONLY?.split(',')
  const go = async (path: string) => { await page.evaluate(h => { location.hash = `#/${h}` }, path); await page.waitForTimeout(700) }
  const themes = process.env.THEMES?.split(',') ?? ['light', 'dark'], sizes = process.env.SIZES?.split(',')
  for (const theme of themes) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    for (const [size, width, height] of [['full', 1440, 900], ['panel', 420, 860], ['phone', 360, 760]] as const) {
      if (sizes ? !sizes.includes(size) : size === 'phone') continue
      await page.setViewportSize({ width, height })
      await page.reload()
      await page.waitForTimeout(600)
      for (const [name, path] of screens) {
        if (only && !only.includes(name)) continue
        await go(path)
        await page.screenshot({ path: `${OUT}/${name}-${size}-${theme}.png` })
        if (name === 'github-pulls' && !only) {
          github.repo('octo/relay').labels = [{ name: 'delivery', color: '5319e7', description: '' }]
          github.push('octo/relay', { 'src/retry.ts': `export const waits = [10, 60, 600]\n` }, 'Wait longer between tries', 'retry-waits')
          github.push('octo/relay', { 'src/retry.test.ts': `test('waits', () => {})\n` }, 'Cover the waits', 'retry-waits')
          await page.getByRole('button', { name: 'Check GitHub now' }).click()
          await page.waitForTimeout(1200)
          await page.getByRole('button', { name: 'New pull request' }).first().click()
          await page.waitForTimeout(900)
          await page.screenshot({ path: `${OUT}/new-pull-${size}-${theme}.png` })
          await page.getByRole('button', { name: /^Files changed/ }).click()
          await page.locator('.pull-changes').scrollIntoViewIfNeeded()
          await page.waitForTimeout(400)
          await page.screenshot({ path: `${OUT}/new-pull-files-${size}-${theme}.png` })
          await page.getByRole('button', { name: 'Cancel' }).click()
          github.push('octo/relay', { 'src/long.ts': Array.from({ length: 90 }, (_, i) => `export const line${i} = ${i}`).join('\n') }, 'A long file', 'retry-waits')
          await page.getByRole('button', { name: 'Check GitHub now' }).click()
          await page.waitForTimeout(1200)
          await go(`${p}/github?show=pulls&compare=main...retry-waits`)
          await page.waitForTimeout(900)
          await page.screenshot({ path: `${OUT}/compare-${size}-${theme}.png` })
          await page.locator('.diff-file', { hasText: 'long.ts' }).getByText('line60 =').scrollIntoViewIfNeeded()
          await page.waitForTimeout(400)
          await page.screenshot({ path: `${OUT}/compare-scrolled-${size}-${theme}.png` })
        }
        if (name === 'roadmap' && size === 'full') { await page.getByRole('radio', { name: 'Timeline' }).or(page.getByRole('button', { name: 'Timeline' })).first().click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/timeline-full-${theme}.png` }) }
        if (name === 'tasks' && size === 'full') { await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/board-full-${theme}.png` }); await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click() }
      }
    }
    if (sizes) continue
    await page.setViewportSize({ width: 1440, height: 900 })
    await go('projects')
    await page.getByRole('button', { name: 'New project' }).first().click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/new-project-full-${theme}.png` })
    await page.keyboard.press('Escape')
    const popup = await context.newPage()
    await popup.setViewportSize({ width: 800, height: 600 })
    await page.evaluate(a => new Promise<void>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const t = r.result.transaction('approvals', 'readwrite'); t.objectStore('approvals').put(a); t.oncomplete = () => ok() } }), approval(relay.id))
    await page.reload()
    await go('approvals')
    await page.screenshot({ path: `${OUT}/approvals-full-${theme}.png` })
    await popup.goto(`chrome-extension://${extensionId}/popup-app.html`)
    // The popup is the app: Home is the dashboard, the menu at the top left opens every page.
    for (const [name, path] of [['home', 'home'], ['tasks', 'inbox'], ['projects', 'projects']]) { await popup.goto(`chrome-extension://${extensionId}/popup-app.html#/${path}`); await popup.waitForTimeout(700); await popup.screenshot({ path: `${OUT}/popup-${name}-${theme}.png` }) }
    await popup.locator('.p-head').getByRole('button', { name: /Menu/ }).click(); await popup.waitForTimeout(500); await popup.screenshot({ path: `${OUT}/popup-menu-${theme}.png` })
    await popup.close()
    await page.evaluate(() => new Promise<void>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const t = r.result.transaction('approvals', 'readwrite'); t.objectStore('approvals').clear(); t.oncomplete = () => ok() } }))
  }
})
