import { mkdirSync } from 'node:fs'
import { test } from './fixtures'
import { approval, seed } from './seed'

/** Not a test: every screen in both themes, for looking at. SHOTS=1 OUT=<dir> npx playwright test screens */
const OUT = process.env.OUT ?? 'test-results/screens'

test('screens', async ({ blank: page, github, extensionId, context }) => {
  test.setTimeout(300_000)
  mkdirSync(OUT, { recursive: true })
  const { signIn } = await import('./fixtures')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  await page.getByRole('button', { name: 'Sign in with GitHub' }).waitFor()
  await page.screenshot({ path: `${OUT}/signin.png` })
  const { relay, retry } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const p = `projects/${relay.id}`
  await page.goto(`chrome-extension://${extensionId}/index.html#/${p}`)
  await page.waitForTimeout(1500)
  const docs = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result) } }))
  const ms = await page.evaluate(() => new Promise<any[]>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const q = r.result.transaction('milestones').objectStore('milestones').getAll(); q.onsuccess = () => ok(q.result) } }))
  const doc = docs.find(d => d.title === 'How Relay works').id, csv = docs.find(d => d.format === 'file').id, md = docs.find(d => d.format === 'md').id
  const milestone = ms.find(m => m.title === 'Retries').id
  const screens: [string, string][] = [
    ['home', 'home'], ['inbox', 'inbox'], ['projects', 'projects'], ['overview', p], ['roadmap', `${p}/roadmap`], ['milestone', `${p}/roadmap?milestone=${milestone}`],
    ['tasks', `${p}/tasks`], ['task', `${p}/tasks?task=${retry.id}`], ['handoff', `${p}/handoff`], ['notes', `${p}/notes`], ['docs', `${p}/docs`], ['doc', `${p}/docs/${doc}`], ['doc-edit', `${p}/docs/${doc}?edit=1`], ['doc-csv', `${p}/docs/${csv}`], ['doc-md', `${p}/docs/${md}`],
    ['github', `${p}/github`], ['github-pr', `${p}/github?pr=3`], ['github-issues', `${p}/github?show=issues&issue=1`], ['github-commits', `${p}/github?show=commits`], ['github-branches', `${p}/github?show=branches`], ['github-releases', `${p}/github?show=releases`], ['github-pulls', `${p}/github?show=pulls`], ['github-readme', `${p}/github?show=readme`], ['activity', `${p}/activity`],
    ['snippets', 'snippets'], ['settings', 'settings'], ['trash', 'trash'], ['add', 'add?url=https://github.com/octo/relay/issues/2'],
  ]
  const only = process.env.ONLY?.split(',')
  const go = async (path: string) => { await page.evaluate(h => { location.hash = `#/${h}` }, path); await page.waitForTimeout(700) }
  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    for (const [size, width, height] of [['full', 1440, 900], ['panel', 420, 860]] as const) {
      await page.setViewportSize({ width, height })
      await page.reload()
      await page.waitForTimeout(600)
      for (const [name, path] of screens) {
        if (only && !only.includes(name)) continue
        await go(path)
        await page.screenshot({ path: `${OUT}/${name}-${size}-${theme}.png` })
        if (name === 'roadmap' && size === 'full') { await page.getByRole('radio', { name: 'Timeline' }).or(page.getByRole('button', { name: 'Timeline' })).first().click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/timeline-full-${theme}.png` }) }
        if (name === 'tasks' && size === 'full') { await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Board' }).click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/board-full-${theme}.png` }); await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'List' }).click() }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await go('projects')
    await page.getByRole('button', { name: 'New project' }).first().click()
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/new-project-full-${theme}.png` })
    await page.keyboard.press('Escape')
    const popup = await context.newPage()
    await popup.setViewportSize({ width: 400, height: 600 })
    await page.evaluate(a => new Promise<void>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const t = r.result.transaction('approvals', 'readwrite'); t.objectStore('approvals').put(a); t.oncomplete = () => ok() } }), approval(relay.id))
    await page.reload()
    await go('approvals')
    await page.screenshot({ path: `${OUT}/approvals-full-${theme}.png` })
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    for (const tab of ['Home', 'Unsorted', 'Projects']) { await popup.getByRole('button', { name: new RegExp(`^\\d* ?${tab}`) }).last().click(); await popup.waitForTimeout(500); await popup.screenshot({ path: `${OUT}/popup-${tab.toLowerCase()}-${theme}.png` }) }
    await popup.close()
    await page.evaluate(() => new Promise<void>(ok => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => { const t = r.result.transaction('approvals', 'readwrite'); t.objectStore('approvals').clear(); t.oncomplete = () => ok() } }))
  }
})
