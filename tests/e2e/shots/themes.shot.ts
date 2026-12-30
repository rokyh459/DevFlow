import { mkdirSync } from 'node:fs'
import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: every colour theme in light and dark, for looking at. SHOTS=1 OUT=<dir> npx playwright test themes; PALETTES=onyx,… and ONLY=tasks,… take fewer. */
const OUT = process.env.OUT ?? 'build/test-results/themes'

test('colour themes', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(600_000)
  mkdirSync(OUT, { recursive: true })
  const { relay, retry } = await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const p = `projects/${relay.id}`
  // Docs and files in no project, one of each kind: their cards have the coloured tiles and "Add to project".
  const doc = await page.evaluate(() => new Promise<string>(ok => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => {
      const t = r.result.transaction('docs', 'readwrite'), store = t.objectStore('docs'), all = store.getAll()
      all.onsuccess = () => {
        const md = all.result.find(d => d.title === 'How Relay works'), file = all.result.find(d => d.format === 'file')
        store.put({ ...md, id: 'shot-plan', title: 'Plan', projectId: null })
        store.put({ ...md, id: 'shot-page', title: 'Page', format: 'page', projectId: null })
        for (const [name, mime] of [['slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'], ['diagram.png', 'image/png'], ['contract.pdf', 'application/pdf'], ['table.csv', 'text/csv']]) store.put({ ...file, id: `shot-${name}`, title: name, projectId: null, file: { ...file.file, name, mime } })
        t.oncomplete = () => ok(md.id)
      }
    }
  }))
  const only = process.env.ONLY?.split(',')
  const screens = ([['home', 'home'], ['overview', p], ['tasks', `${p}/tasks`], ['docs', 'inbox/docs'], ['doc', `${p}/docs/${doc}`], ['notes', `${p}/notes`], ['roadmap', `${p}/roadmap`], ['appearance', 'settings/appearance'], ['task', `${p}/tasks?task=${retry.id}`]] as const).filter(([name]) => !only || only.includes(name))
  await page.setViewportSize({ width: 1280, height: 800 })
  for (const palette of process.env.PALETTES?.split(',') ?? ['blue', 'violet', 'emerald', 'amber', 'crimson', 'onyx']) for (const theme of ['light', 'dark']) {
    await page.evaluate(([p, t]) => { localStorage.setItem('devflow-palette', p); localStorage.setItem('devflow-theme', t); location.hash = '#/home' }, [palette, theme])
    await page.reload()
    for (const [name, path] of screens) {
      await page.evaluate(h => { location.hash = `#/${h}` }, path)
      await page.waitForTimeout(1000)
      if (name === 'docs') { await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Cards' }).click(); await page.waitForTimeout(400) }
      if (name === 'tasks') {
        for (const title of ['Time out slow receivers', 'Write the quick start']) await page.getByTestId('task-row').filter({ hasText: title }).first().getByRole('checkbox', { name: 'Select' }).click()
        await page.locator('.dt-dock-num', { hasText: '2' }).waitFor()
        await page.waitForTimeout(1500)
      }
      await page.screenshot({ path: `${OUT}/${name}-${palette}-${theme}.png` })
      if (name === 'tasks') await page.getByRole('button', { name: 'Clear selection' }).click()
    }
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Close' }).first().click({ timeout: 2000 }).catch(() => {})
  }
})
