import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { newId } from '@devflow/core/model/ids'
import { projectSchema, taskSchema } from '@devflow/core/model/schemas'
import { chromiumPath, extensionIdOf, signIn, test, TO_FAKE } from '../support/fixtures'

/*
 * How much a page costs to open, with 1,000 tasks: SHOTS=1 npx playwright test speed. EXT=<folder of another build> measures that one, to
 * compare. HISTORY=10000: that many changes in Activity too, as after a year or so. ONLY=home,task: just those. Every page is opened fresh five times, and the middle one counts. The picture shown before the page is ready is left out.
 */
const EXT = resolve(process.env.EXT ?? 'build/extension-e2e'), RUNS = Number(process.env.RUNS ?? 5), HISTORY = Number(process.env.HISTORY ?? 0), ONLY = process.env.ONLY?.split(',')
const PAGES = { home: '#/home', tasks: '#/inbox', project: '#/projects/{p}/tasks', routine: '#/routine', ...(HISTORY ? { activity: '#/activity', 'project activity': '#/projects/{p}/activity', /* Last: its window opens again in the next tab. */ task: '#/projects/{p}/tasks?task={t}' } : {}) }
/** What has to be there, where that isn't the page's title. */
const READY: Record<string, string> = { task: '.history li', activity: '.feed li:has-text("moved “Task")', 'project activity': '.feed li:has-text("moved “Task")' }

test('cost of opening a page', async ({ github }, info) => {
  test.setTimeout(240_000)
  void github
  const context = await chromium.launchPersistentContext(info.outputPath('profile'), { executablePath: chromiumPath(), headless: true, viewport: { width: 1280, height: 860 }, args: [TO_FAKE, `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] })
  const id = await extensionIdOf(context), first = await context.newPage()
  await signIn(first, id)
  const now = new Date().toISOString(), base = { schemaVersion: 1, createdAt: now, updatedAt: now, deletedAt: null }
  const project = projectSchema.parse({ ...base, id: newId(), name: 'Speed', key: 'SP' })
  const tasks = Array.from({ length: 1000 }, (_, i) => taskSchema.parse({ ...base, id: newId(), projectId: i % 5 ? project.id : null, number: i % 5 ? i + 1 : null, title: `Task number ${i}`, status: ['Todo', 'In Progress', 'Done', 'Done'][i % 4] }))
  // The task that is opened was changed long ago, so all of the history has to be gone through.
  const activity = Array.from({ length: HISTORY }, (_, i) => { const of = i < 5 ? tasks[1] : tasks[2 + i % 900]; return { id: newId(), at: new Date(Date.now() - (HISTORY - i) * 3_000_000).toISOString(), actor: 'someone', via: 'ui', action: 'task.update', summary: `Moved “${of.title}” to In Progress`, projectId: of.projectId, targets: [{ type: 'task', id: of.id }] } })
  await first.evaluate(async ({ project, tasks, activity }) => {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('devflow-v3'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const t = db.transaction(['projects', 'tasks', 'activity'], 'readwrite')
    t.objectStore('projects').put(project)
    for (const x of tasks) t.objectStore('tasks').put(x)
    for (const x of activity) t.objectStore('activity').put(x)
    await new Promise(ok => { t.oncomplete = ok })
    db.close()
  }, { project, tasks, activity })
  await first.close()
  await context.addInitScript(() => {
    for (const k of Object.keys(localStorage)) if (/snap/i.test(k)) localStorage.removeItem(k)
    const w = window as any
    w.reads = 0; w.rows = 0
    for (const p of [IDBObjectStore.prototype, IDBIndex.prototype] as any[]) for (const m of ['getAll', 'openCursor', 'get', 'getAllKeys', 'openKeyCursor', 'count']) {
      const was = p[m]
      p[m] = function (...a: unknown[]) { w.reads++; const r = was.apply(this, a); if (m === 'getAll') r.addEventListener('success', () => { w.rows += r.result.length }); return r }
    }
  })
  const out: Record<string, unknown> = {}
  for (const [name, hash] of Object.entries(PAGES).filter(([n]) => !ONLY || ONLY.includes(n))) {
    const runs: { shown: number; work: number; reads: number; rows: number }[] = []
    for (let i = 0; i < RUNS; i++) {
      const page = await context.newPage(), cdp = await context.newCDPSession(page)
      await cdp.send('Performance.enable')
      await page.goto(`chrome-extension://${id}/index.html${hash.replace('{p}', project.id).replace('{t}', tasks[1].id)}`)
      await page.locator(READY[name] ?? 'main h1').first().waitFor({ timeout: 20_000 })
      const shown = await page.evaluate(() => performance.now())
      await page.waitForTimeout(2_000)
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]))
      const seen = await page.evaluate(() => ({ reads: (window as any).reads, rows: (window as any).rows }))
      runs.push({ shown: Math.round(shown), work: Math.round(m.TaskDuration * 1000), ...seen })
      await page.close()
    }
    out[name] = Object.fromEntries((['shown', 'work', 'reads', 'rows'] as const).map(k => [k, runs.map(r => r[k]).sort((a, b) => a - b)[RUNS >> 1]]))
  }
  await context.close()
  mkdirSync('build/test-results', { recursive: true })
  writeFileSync(info.outputPath('speed.json'), JSON.stringify(out, null, 2))
  console.log(EXT)
  console.table(out)
})
